import assert from 'node:assert/strict'
import test from 'node:test'
import { decodePolyline, routeDistance } from '../src/legs/polyline.ts'
import { buildSketch, closestSketchEdge, MAX_SKETCH_STATIONS, sketchInterior, sketchLines, updateSketchHistory } from '../src/legs/route-sketch.ts'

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

test('hits only solid edges during a new sketch and inserts between the selected endpoints', () => {
  const points = [{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }, { x: 200, y: 100 }]
  const { solid, tail } = sketchLines(points, false)
  assert.deepEqual(tail, points.slice(-2))
  assert.deepEqual(sketchLines([points[0], points[3]], false).solid, [points[0]])
  const edge = closestSketchEdge(solid, { x: 50, y: 104 }, 18)
  assert.deepEqual(edge, { index: 1, point: { x: 50, y: 100 } })
  assert.equal(closestSketchEdge(solid, { x: 150, y: 100 }, 18), undefined)
  const edited = sketchLines(points, true)
  assert.deepEqual(edited.tail, [])
  assert.equal(closestSketchEdge(edited.solid, { x: 150, y: 100 }, 18).index, 2)
  const inserted = { lat: 10.0025, lng: 20.002 }
  const history = updateSketchHistory([[first, second]], { type: 'insert', index: edge.index, point: inserted })
  assert.deepEqual(history.at(-1), [first, inserted, second])
})

test('marks, renames and clears a station on an interior turn and undoes each type of edit', () => {
  const moved = { lat: 10.002, lng: 20.002 }
  const actions = [
    { type: 'insert', index: 0, point: first },
    { type: 'insert', index: 1, point: second },
    { type: 'station', index: 0, name: '星塔' },
    { type: 'station', index: 0, name: '新星塔' },
    { type: 'move', index: 0, point: moved },
    { type: 'station', index: 0 },
    { type: 'delete', index: 1 },
  ]
  const states = [
    [], [first], [first, second], [{ ...first, station: '星塔' }, second],
    [{ ...first, station: '新星塔' }, second], [{ ...moved, station: '新星塔' }, second],
    [moved, second], [moved],
  ]
  let history = [[]]
  for (const [index, action] of actions.entries()) {
    history = updateSketchHistory(history, action)
    assert.deepEqual(history.at(-1), states[index + 1])
  }
  for (const [index, turns] of states.entries()) {
    const station = turns[0]?.station
    const { segments, distanceM } = buildSketch(from, to, turns, false)
    const { solid, tail } = sketchLines([from, ...turns, to], false)
    assert.deepEqual(segments.map(segment => [segment.fromName, segment.toName]),
      station ? [[null, station], [station, null]] : [[null, null]])
    if (!station) assert.equal(distanceM, routeDistance([...solid, tail.at(-1)]))
    assert.equal(distanceM, segments.reduce((sum, segment) => sum + segment.distanceM, 0))
    assert.deepEqual(history.at(-1), states.at(-index - 1))
    history = updateSketchHistory(history, { type: 'undo' })
  }
  assert.deepEqual(history, [[]])
})
