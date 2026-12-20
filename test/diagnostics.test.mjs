import assert from 'node:assert/strict'
import test from 'node:test'
import { Logger } from '@firebase/logger'
import { onLog } from 'firebase/app'
import { setLogLevel } from 'firebase/firestore'

const key = 'travel-map:sync-diagnostics'
const eventsKey = key + ':events'

function browser(t) {
  const values = new Map()
  const changes = []
  const location = { search: '' }
  const localStorage = {
    getItem: name => values.get(name) ?? null,
    setItem(name, value) { changes.push(['set', name]); values.set(name, value) },
    removeItem(name) { changes.push(['remove', name]); values.delete(name) },
  }
  for (const [name, value] of Object.entries({ location, localStorage, navigator: { onLine: true } })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : Reflect.deleteProperty(globalThis, name))
  }
  let loads = 0
  async function load(search = '') {
    location.search = search
    return import(`../src/firebase/diagnostics.ts?${encodeURIComponent(t.name)}-${++loads}`)
  }
  return { values, changes, load }
}

test('diagnostics default to off and never write to storage while disabled', async t => {
  const { values, changes, load } = browser(t)
  const diagnostic = await load()
  assert.equal(diagnostic.diagnosticsEnabled, false)
  const updated = t.mock.fn()
  const unsubscribe = diagnostic.subscribeDiagnostics(updated)
  diagnostic.recordEvent('online')
  diagnostic.recordFailure('寫入', 'trips/fictional', { code: 'permission-denied' })
  diagnostic.recordPhotoDownload('fictional-place', 4)
  diagnostic.recordPhotoUpload(930, 32, 32)
  diagnostic.observeTokens(null)
  const logger = new Logger('@firebase/firestore')
  const handler = t.mock.fn()
  logger.userLogHandler = handler
  diagnostic.captureFirestoreLogs()
  assert.equal(logger.userLogHandler, handler)
  assert.equal(diagnostic.startStartupDiagnostics(), undefined)
  assert.deepEqual(diagnostic.getFirestoreLogLines(), [])
  unsubscribe()
  assert.deepEqual(diagnostic.getDiagnostics(), {
    events: [], failures: [], lifetimes: [], tokenFailure: undefined, photoDownloads: new Map(), latestPhotoUpload: undefined,
    firestoreLogCount: 0,
  })
  assert.equal(updated.mock.callCount(), 0)
  assert.deepEqual(changes, [])
  assert.equal(values.size, 0)
})

test('Firestore debug logs retain the first 200 and last 100 lines in memory', async t => {
  const { values, changes, load } = browser(t)
  const enabled = await load('?diag=1')
  const firestore = new Logger('@firebase/firestore')
  const otherSdk = new Logger('@firebase/auth')
  t.after(() => { onLog(null); setLogLevel('info') })
  changes.length = 0
  enabled.captureFirestoreLogs()
  const token = 'eyJabc.def_123.xyz-456'
  otherSdk.debug('not a Firestore log')
  firestore.debug(`Authorization: Bearer ${token}\r\nunsigned token: eyJheader.payload.`)
  assert.equal(enabled.getDiagnostics().firestoreLogCount, 2)
  assert.equal(enabled.getFirestoreLogLines().length, 2)
  for (let i = 3; i <= 305; i++) firestore.debug(`line ${i} ${'a'.repeat(500)}`)
  const logs = enabled.getFirestoreLogLines()
  assert.equal(enabled.getDiagnostics().firestoreLogCount, 300)
  assert.equal(logs.length, 301)
  assert.match(logs[0], /^\d+ ms Authorization: Bearer \[token\]$/)
  assert.match(logs[1], /^\d+ ms unsigned token: \[token\]$/)
  assert.match(logs[199], /^\d+ ms line 200 /)
  assert.equal(logs[200], '…略去 5 行…')
  assert.match(logs[201], /^\d+ ms line 206 /)
  assert.match(logs.at(-1), /^\d+ ms line 305 /)
  assert.equal(logs.at(-1).length, 400)
  assert.ok(logs.every(line => line.length <= 400 && !line.includes(token)))
  assert.deepEqual(changes, [])
  assert.deepEqual([...values], [[key, '1']])
  assert.deepEqual((await load()).getFirestoreLogLines(), [])
})

test('startup checks report the latest step at 10 and 30 seconds until a server snapshot arrives', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { load } = browser(t)
  const waiting = await load('?diag=1')
  const startup = waiting.startStartupDiagnostics()
  startup.step('暫停連線：開始')
  t.mock.timers.tick(10_000)
  assert.equal(waiting.getDiagnostics().events[0].message, '啟動 10 秒仍未收到伺服器快照（最後一步：暫停連線：開始）')
  startup.step('恢復連線：完成')
  t.mock.timers.tick(20_000)
  assert.equal(waiting.getDiagnostics().events[0].message, '啟動 30 秒仍未收到伺服器快照（最後一步：恢復連線：完成）')
  const ready = await load()
  const nextStartup = ready.startStartupDiagnostics()
  const beforeSnapshot = ready.getDiagnostics().events
  nextStartup.receivedSnapshot()
  t.mock.timers.tick(30_000)
  assert.equal(ready.getDiagnostics().events, beforeSnapshot)
})

test('diag=1 preserves diagnostics across loads and diag=0 clears the saved data', async t => {
  const { values, changes, load } = browser(t)
  const enabled = await load('?diag=1')
  assert.equal(enabled.diagnosticsEnabled, true)
  enabled.recordEvent('online')
  enabled.recordPhotoDownload('fictional-place', 4)
  enabled.recordPhotoDownload('fictional-place', 1)
  enabled.recordPhotoUpload(930, 32, 32)
  assert.equal(enabled.getDiagnostics().photoDownloads.get('fictional-place'), 5)
  assert.deepEqual(enabled.getDiagnostics().latestPhotoUpload, { bytes: 930, width: 32, height: 32 })
  assert.equal(values.get(key), '1')
  const next = await load()
  assert.equal(next.diagnosticsEnabled, true)
  assert.deepEqual(next.getDiagnostics().events.map(event => event.message), ['online'])
  assert.equal(next.getDiagnostics().photoDownloads.size, 0)
  assert.equal(next.getDiagnostics().latestPhotoUpload, undefined)

  changes.length = 0
  const disabled = await load('?diag=0')
  assert.equal(disabled.diagnosticsEnabled, false)
  assert.deepEqual(disabled.getDiagnostics().events, [])
  disabled.recordEvent('online')
  assert.deepEqual(changes, [['remove', key], ['remove', eventsKey]])
  assert.equal(values.size, 0)
  assert.equal((await load()).diagnosticsEnabled, false)
})
