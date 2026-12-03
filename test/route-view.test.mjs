import assert from 'node:assert/strict'
import test from 'node:test'
import { encodePolyline } from '../src/legs/polyline.ts'
import { connectionPoints, draftLabel, formatDistance, manualSegmentLabels, optionLetter, optionMode, primaryOption, routeNeedsRefresh } from '../src/legs/route-view.ts'

const from = { lng: 5, lat: 10 }
const midway = { lng: 5.002, lat: 10.005 }
const to = { lng: 5.01, lat: 10.01 }
const leg = { draftKind: 'walk', draftDurationMin: 5.5, draftPolyline: encodePolyline([from, midway, to]), primaryOptionId: 'bad' }

test('formats route and position adjustment distances in meters or kilometers', () => {
  assert.equal(formatDistance(0), '0 m')
  assert.equal(formatDistance(125.6), '126 m')
  assert.equal(formatDistance(999), '999 m')
  assert.equal(formatDistance(1000), '1.0 km')
  assert.equal(formatDistance(1256), '1.3 km')
})

test('provides earliest fallback, the longest ride icon, and sequential option letters', () => {
  const first = { id: 'first', kind: 'transit', segments: [
    { mode: 'walk', durationMin: 30 }, { mode: 'bus', durationMin: 10 }, { mode: 'train', durationMin: 15 },
  ] }
  const second = { id: 'second' }
  assert.equal(primaryOption(leg, [first, second]), first)
  assert.equal(primaryOption({ ...leg, primaryOptionId: 'second' }, [first, second]), second)
  assert.equal(optionMode(first), 'train')
  assert.deepEqual([0, 2, 25, 26, 52].map(optionLetter), ['A', 'C', 'Z', 'AA', 'BA'])
})

test('frames the full route and checks draft or alternate endpoints against the relocation threshold', () => {
  assert.ok(connectionPoints(leg, [], from, to).some(point => point.lat === midway.lat))
  assert.equal(draftLabel(leg, from, to), '約 6 分')
  assert.ok(!routeNeedsRefresh(leg, [], { ...from, lat: from.lat + 0.0008 }, to))
  assert.ok(routeNeedsRefresh(leg, [], { ...from, lat: from.lat + 0.001 }, to))
  const option = { segments: [{ polyline: encodePolyline([from, { ...to, lat: to.lat - 0.001 }]) }] }
  assert.ok(routeNeedsRefresh(leg, [option], from, to))
  assert.ok(!routeNeedsRefresh({ ...leg, draftPolyline: 'invalid geometry' }, [], from, to))
})

test('uses the selected manual mode and both place names for a single segment', () => {
  const segment = { mode: 'other', fromName: null, toName: null }
  assert.deepEqual(manualSegmentLabels({ manualMode: 'taxi', segments: [segment] }, 0, '星塔廣場', '月岸觀景台'),
    { title: '計程車', endpoints: '星塔廣場 → 月岸觀景台' })
  assert.deepEqual(segment, { mode: 'other', fromName: null, toName: null })
})

test('adds place names only at the outer ends of a manual route with multiple segments', () => {
  const segments = [
    { mode: 'other', fromName: null, toName: '星塔站' },
    { mode: 'other', fromName: '星塔站', toName: '月岸站' },
    { mode: 'other', fromName: '月岸站', toName: null },
  ]
  assert.deepEqual(segments.map((_, index) =>
    manualSegmentLabels({ manualMode: 'transit', segments }, index, '星塔廣場', '月岸觀景台')), [
    { title: '大眾運輸', endpoints: '星塔廣場 → 星塔站' },
    { title: '大眾運輸', endpoints: '星塔站 → 月岸站' },
    { title: '大眾運輸', endpoints: '月岸站 → 月岸觀景台' },
  ])
})
