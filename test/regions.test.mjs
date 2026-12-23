import assert from 'node:assert/strict'
import test from 'node:test'
import { isRegion, isRegionList, mapFile, normalizeRegions, regionLabel } from '../src/offline/regions.ts'
import { archiveMigration } from '../src/offline/archive-migration.ts'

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

test('regions accept both file formats and an optional, bounded label', () => {
  const file = mapFile('star-port')
  const fresh = { ...region, file, label: '星港地圖' }
  assert.ok(isRegion(fresh))
  for (const invalid of [file + '?a=b', file + '#anchor', file.replace('https:', 'http:'),
    file.replace('web.app/', 'web.app:443/'), file.replace('web.app/', 'web.app/tiles/'),
    file.replace('web.app', 'web.app.example'), file.replace('star-port', '%73tar-port'),
    '/tiles/a/b.pmtiles', '/tiles/star--port.pmtiles', '/tiles/Star-Port.pmtiles']) {
    assert.equal(isRegion({ ...region, file: invalid }), false, invalid)
  }
  for (const label of ['', 'a'.repeat(41), '星\n港', '星\u007f港', null, undefined]) {
    assert.equal(isRegion({ ...region, label }), false)
  }
  assert.ok(isRegion({ ...region, label: '🗺'.repeat(40) }))
  assert.deepEqual(normalizeRegions([region, { ...fresh, builtAt: '2026-12-04T00:00:00Z' }]),
    [{ ...fresh, builtAt: '2026-12-04T00:00:00Z' }])
  assert.deepEqual(normalizeRegions([region, region]), [{ ...region, file }])
  assert.equal(regionLabel(fresh, { ...fresh, label: '主機名稱' }), '主機名稱')
  assert.equal(regionLabel(fresh, region), '星港地圖')
  assert.equal(regionLabel(region), '星港')
})

test('archive key migration is idempotent and keeps the newer file without moving it', () => {
  const file = mapFile('star-port')
  const old = { key: 'old-file', backend: 'opfs', region }
  const newer = { key: 'new-file', backend: 'cache', region: { ...region, file, builtAt: '2026-12-05T00:00:00Z' } }
  const normalized = { ...old, region: { ...region, file } }
  assert.deepEqual(archiveMigration(new Map([[region.file, old]])), { removed: [region.file], updates: new Map([[file, normalized]]) })
  assert.deepEqual(archiveMigration(new Map([[file, newer]])), { removed: [], updates: new Map() })
  assert.deepEqual(archiveMigration(new Map([[region.file, old], [file, newer]])), { removed: [region.file], updates: new Map() })
  const older = { ...newer, region: { ...newer.region, builtAt: '2026-12-02T00:00:00Z' } }
  for (const entries of [[[region.file, old], [file, older]], [[file, older], [region.file, old]]]) {
    assert.deepEqual(archiveMigration(new Map(entries)), { removed: [region.file], updates: new Map([[file, normalized]]) })
  }
  assert.deepEqual(archiveMigration(new Map([[file, normalized]])), { removed: [], updates: new Map() })
})
