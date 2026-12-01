import assert from 'node:assert/strict'
import test from 'node:test'
import { encodePolyline } from '../src/legs/polyline.ts'
import { connectionPoints, draftLabel, optionLetter, optionMode, primaryOption, routeNeedsRefresh } from '../src/legs/route-view.ts'

const from = { lng: 5, lat: 10 }
const midway = { lng: 5.002, lat: 10.005 }
const to = { lng: 5.01, lat: 10.01 }
const leg = { draftKind: 'walk', draftDurationMin: 5.5, draftPolyline: encodePolyline([from, midway, to]), primaryOptionId: 'bad' }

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
