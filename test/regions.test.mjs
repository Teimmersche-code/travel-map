import assert from 'node:assert/strict'
import test from 'node:test'
import { isRegion, isRegionList } from '../src/offline/regions.ts'

const region = { name: '星港', file: '/tiles/star-port.pmtiles', sizeBytes: 100, bbox: [-1, -2, 3, 4], builtAt: '2026-12-03T00:00:00.0000000Z' }
test('regions validate keys, coordinates, path, size, timestamp and list uniqueness', () => {
  assert.ok(isRegion(region))
  for (const patch of [{ name: '' }, { name: 'a'.repeat(101) }, { extra: true }, { bbox: [0, 0, 0, 1] },
    { bbox: [0, 0, 2, 91] }, { bbox: [-181, 1, 2, 3] }, { bbox: [0, 2, 3, 1] }, { bbox: [0, NaN, 2, 3] },
    { file: '/tiles/../x.pmtiles' }, { file: '//elsewhere/x.pmtiles' }, { file: '/tiles/x' },
    { sizeBytes: 0 }, { sizeBytes: 1.1 }, { builtAt: '2026-02-30T09:00:00Z' }, { file: '/tiles/%2e%2e/x.pmtiles' }, { builtAt: 'tomorrow' }, { builtAt: '2026-11-01' }]) {
    assert.equal(isRegion({ ...region, ...patch }), false)
  }
  assert.equal(isRegion({}), false)
  const list = Array.from({ length: 10 }, (_, i) => ({ ...region, file: '/tiles/map-' + i + '.pmtiles' }))
  assert.ok(isRegionList(list))
  assert.equal(isRegionList([...list, region]), false)
  assert.equal(isRegionList([region, region]), false)
})
