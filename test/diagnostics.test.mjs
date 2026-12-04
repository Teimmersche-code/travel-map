import assert from 'node:assert/strict'
import test from 'node:test'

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
  for (const [name, value] of Object.entries({ location, localStorage })) {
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
  unsubscribe()
  assert.deepEqual(diagnostic.getDiagnostics(), {
    events: [], failures: [], lifetimes: [], tokenFailure: undefined, photoDownloads: new Map(), latestPhotoUpload: undefined,
  })
  assert.equal(updated.mock.callCount(), 0)
  assert.deepEqual(changes, [])
  assert.equal(values.size, 0)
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
