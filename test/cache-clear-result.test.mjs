import assert from 'node:assert/strict'
import test from 'node:test'

const key = 'travel-map:cache-clear-result'
const now = 1_800_000_000_000

function mockResultStorage(t) {
  const records = new Map()
  const storage = {
    getItem: key => records.get(key) ?? null,
    setItem: (key, value) => records.set(key, value),
    removeItem: key => records.delete(key),
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })
  t.mock.method(Date, 'now', () => now)
  return storage
}

const loadDocument = document => import(`../src/firebase/cache-clear-result.ts?document=${document}`)

test('a clear result is consumed once and remains available to a settings remount', async t => {
  const storage = mockResultStorage(t)
  const beforeClear = await loadDocument('before-clear')
  beforeClear.saveCacheClearResult('cleared')
  assert.deepEqual(JSON.parse(storage.getItem(key)), { result: 'cleared', at: now })

  const mountSettings = async () => (await loadDocument('after-clear')).cacheClearResult
  assert.equal(await mountSettings(), 'cleared')
  assert.equal(storage.getItem(key), null)
  assert.equal(await mountSettings(), 'cleared')
  assert.equal((await loadDocument('after-reload')).cacheClearResult, null)
})

test('a failed clear is available at the ten-minute boundary', async t => {
  const storage = mockResultStorage(t)
  storage.setItem(key, JSON.stringify({ result: 'failed', at: now - 10 * 60 * 1000 }))

  assert.equal((await loadDocument('failed-clear')).cacheClearResult, 'failed')
  assert.equal(storage.getItem(key), null)
})

test('an expired or malformed result is removed without showing a message', async t => {
  const storage = mockResultStorage(t)
  storage.setItem(key, JSON.stringify({ result: 'cleared', at: now - 10 * 60 * 1000 - 1 }))
  assert.equal((await loadDocument('expired')).cacheClearResult, null)
  assert.equal(storage.getItem(key), null)

  storage.setItem(key, 'invalid json')
  assert.equal((await loadDocument('malformed')).cacheClearResult, null)
  assert.equal(storage.getItem(key), null)
})
