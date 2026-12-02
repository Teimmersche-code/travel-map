import assert from 'node:assert/strict'
import test from 'node:test'
import { decodePolyline, routeDistance } from '../src/legs/polyline.ts'
import { buildSketch, MAX_SKETCH_STATIONS, sketchInterior } from '../src/legs/route-sketch.ts'

const from = { lat: 10, lng: 20 }
const to = { lat: 10, lng: 20.004 }
const first = { lat: 10.002, lng: 20.001 }
const second = { lat: 10.003, lng: 20.003 }

test('stores fixed ends as a straight segment with no turns', () => {
  const { segments, distanceM } = buildSketch(from, to, [], false)
  assert.equal(segments.length, 1)
  assert.equal(segments[0].mode, 'other')
  assert.deepEqual(decodePolyline(segments[0].polyline), [from, to])
  assert.deepEqual([segments[0].fromName, segments[0].toName], [null, null])
  assert.equal(distanceM, routeDistance([from, to]))
})

test('keeps each turn and measures distance along the line', () => {
  const { segments, distanceM } = buildSketch(from, to, [first, second], true)
  assert.equal(segments[0].mode, 'walk')
  assert.deepEqual(decodePolyline(segments[0].polyline), [from, first, second, to])
  assert.equal(distanceM, routeDistance([from, first, second, to]))
  assert.ok(distanceM > routeDistance([from, to]))
})

test('splits the route at stations and restores those stations for editing', () => {
  const turns = [{ ...first, station: '星港' }, { ...second, station: '月港' }]
  const { segments } = buildSketch(from, to, turns, false)
  assert.deepEqual(segments.map(segment => [segment.fromName, segment.toName]), [
    [null, '星港'], ['星港', '月港'], ['月港', null],
  ])
  assert.deepEqual(segments.map(segment => decodePolyline(segment.polyline)), [
    [from, first], [first, second], [second, to],
  ])
  assert.deepEqual(sketchInterior(segments), turns)
})

test('supports sixteen segments and rejects overflow and invalid names', () => {
  const turns = Array.from({ length: MAX_SKETCH_STATIONS }, (_, i) => ({ ...first, lng: 20 + i / 1000, station: '站' + i }))
  assert.equal(buildSketch(from, to, turns, false).segments.length, 16)
  assert.throws(() => buildSketch(from, to, [...turns, { ...second, station: '多一站' }], false), /格式錯誤/)
  assert.throws(() => buildSketch(from, to, [{ ...first, station: '站'.repeat(201) }], false), /格式錯誤/)
})

test('simplifies nearby walking points and recalculates distances after a turn is moved', () => {
  const almostStraight = { lat: 10.00001, lng: 20.002 }
  const { segments, distanceM } = buildSketch(from, to, [almostStraight], true)
  assert.deepEqual(sketchInterior(segments), [])
  const edited = buildSketch(from, to, [first], true)
  assert.equal(edited.distanceM, routeDistance([from, first, to]))
  assert.ok(edited.distanceM > distanceM)
})
