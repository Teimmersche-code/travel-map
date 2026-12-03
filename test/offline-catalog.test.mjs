import assert from 'node:assert/strict'
import test from 'node:test'
import { downloadDay, exceedsDailyBudget, hasUpdate, parseManifest } from '../src/offline/catalog.ts'

const item = { name: '星港', bbox: [0, 0, 1, 1], file: 'star-port.pmtiles', sizeBytes: 10, builtAt: '2026-05-03T12:00:00Z' }
test('manifest uses local tile paths, rejects malformed and duplicate rows, and compares instants', () => {
  const [region] = parseManifest([item])
  assert.equal(region.file, '/tiles/star-port.pmtiles')
  for (const input of [{}, [null], [item, item], [{ ...item, file: '../a.pmtiles' }], [{ ...item, sizeBytes: -1 }]]) {
    assert.throws(() => parseManifest(input))
  }
  assert.equal(hasUpdate(region, region), false)
  assert.equal(hasUpdate(region, { ...region, builtAt: '2026-05-03T13:59:59+02:00' }), true)
})
test('download budget changes at Pacific midnight in both winter and summer', () => {
  for (const midnight of ['2026-01-09T08:00:00Z', '2026-07-09T07:00:00Z']) {
    assert.notEqual(downloadDay(Date.parse(midnight) - 1), downloadDay(Date.parse(midnight)))
  }
  assert.equal(exceedsDailyBudget(200_000_000, 50_000_000), false)
  assert.equal(exceedsDailyBudget(200_000_001, 50_000_000), true)
})
