import assert from 'node:assert/strict'
import test from 'node:test'
import { deletedFromHost, downloadDay, exceedsDailyBudget, hasUpdate, loadManifest, parseManifest, requireFreshManifest } from '../src/offline/catalog.ts'
import { mapFile } from '../src/offline/regions.ts'

const item = { name: 'star-port', label: '星港', bbox: [0, 0, 1, 1], file: 'star-port.pmtiles', sizeBytes: 10, builtAt: '2026-05-03T12:00:00Z' }
test('manifest uses canonical map site URLs, rejects malformed and duplicate rows, and compares instants', () => {
  const [region] = parseManifest([item])
  assert.equal(region.file, mapFile('star-port'))
  for (const input of [{}, [null], [item, item], [{ ...item, file: '../a.pmtiles' }], [{ ...item, sizeBytes: -1 }],
    [{ ...item, label: '' }], [{ ...item, name: 'another-map' }], [item, { ...item, unwanted: 0 }]]) {
    assert.throws(() => parseManifest(input))
  }
  assert.equal(hasUpdate(region, region), false)
  assert.equal(hasUpdate(region, { ...region, builtAt: '2026-05-03T13:59:59+02:00' }), true)
})

test('manifest cache preserves the last successful response and cannot imply deletion', async t => {
  const values = new Map()
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, 'https://travel-map-ba5ce-tiles.web.app/manifest.json')
    return Response.json(response)
  })
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  t.after(() => { delete globalThis.localStorage })
  let response = [item]
  const fresh = await loadManifest()
  assert.equal(fresh.fresh, true)
  assert.equal(typeof fresh.fetchedAt, 'number')
  const region = fresh.regions[0]
  const absent = { ...region, file: mapFile('another-map') }
  assert.equal(deletedFromHost(absent, fresh), true)
  response = [item, { ...item, sizeBytes: -1 }]
  assert.deepEqual(await loadManifest(), { ...fresh, fresh: false })
  assert.equal(deletedFromHost(absent, await loadManifest()), false)
  await assert.rejects(requireFreshManifest(), /無法讀取/)
  response = []
  assert.equal(deletedFromHost(region, await loadManifest()), true)
  const offline = Object.getOwnPropertyDescriptor(globalThis.navigator, 'onLine')
  Object.defineProperty(globalThis.navigator, 'onLine', { value: false, configurable: true })
  t.after(() => { if (offline) Object.defineProperty(globalThis.navigator, 'onLine', offline); else delete navigator.onLine })
  const calls = globalThis.fetch.mock.callCount()
  assert.equal((await loadManifest()).fresh, false)
  assert.equal(globalThis.fetch.mock.callCount(), calls)
})
test('download budget changes at Pacific midnight in both winter and summer', () => {
  for (const midnight of ['2026-01-09T08:00:00Z', '2026-07-09T07:00:00Z']) {
    assert.notEqual(downloadDay(Date.parse(midnight) - 1), downloadDay(Date.parse(midnight)))
  }
  assert.equal(exceedsDailyBudget(200_000_000, 50_000_000), false)
  assert.equal(exceedsDailyBudget(200_000_001, 50_000_000), true)
})
