import assert from 'node:assert/strict'
import test from 'node:test'
import { decodePolyline, encodePolyline, needsWalkingRoute, routeDistance, storePolyline } from '../src/legs/polyline.ts'
import { formatNowDepartures, formatWeekdayHeadway, groupJourneys, queryWindow, segmentMode, toSegment } from '../src/legs/journeys.ts'

const points = [{ lat: 10, lng: 20 }, { lat: 10.000001, lng: 20.001 }, { lat: 10.001, lng: 20.001 }]
const leg = {
  mode: 'BUS', duration: 300, from: { name: '星港', scheduledTrack: '3' }, to: { name: '月港' },
  displayName: '22', routeShortName: '2', headsign: '月港方向', intermediateStops: [{}],
  legGeometry: { points: encodePolyline(points, 7), precision: 7 },
}

test('polyline handles both precisions, rejects damaged input, and preserves ends when simplifying', () => {
  for (const precision of [6, 7]) assert.deepEqual(decodePolyline(encodePolyline(points, precision), precision), points)
  assert.throws(() => decodePolyline('~'))
  assert.throws(() => decodePolyline('??', 5))
  const long = Array.from({ length: 11000 }, (_, i) => ({ lat: (i % 2) / 2000, lng: i / 10000 }))
  assert.ok(encodePolyline(long).length > 20000)
  const stored = storePolyline(long)
  assert.ok(stored.length <= 20000)
  const decoded = decodePolyline(stored)
  assert.deepEqual([decoded[0], decoded.at(-1)], [long[0], long.at(-1)])
  assert.ok(routeDistance(points) > 200 && routeDistance(points) < 230)
  assert.ok(needsWalkingRoute({ lat: 0, lng: 0 }, { lat: 0, lng: 0.044 }))
  assert.ok(!needsWalkingRoute({ lat: 0, lng: 0 }, { lat: 0, lng: 0.046 }))
})

test('converts mode, route metadata, geometry, and mode-specific distance', () => {
  for (const mode of ['RAIL', 'HIGHSPEED_RAIL', 'LONG_DISTANCE', 'NIGHT_RAIL', 'REGIONAL_RAIL', 'REGIONAL_FAST_RAIL', 'SUBURBAN']) {
    assert.equal(segmentMode(mode), 'train')
  }
  for (const [mode, expected] of Object.entries({ SUBWAY: 'metro', METRO: 'metro', TRAM: 'tram', BUS: 'bus', COACH: 'bus', WALK: 'walk', FERRY: 'other' })) {
    assert.equal(segmentMode(mode), expected)
  }
  assert.deepEqual(toSegment({ ...leg, distance: 99 }), {
    mode: 'bus', line: '22', headsign: '月港方向', fromName: '星港', toName: '月港',
    platform: '3', stops: 2, durationMin: 5, distanceM: routeDistance(points), polyline: encodePolyline(points),
  })
  const walk = toSegment({ ...leg, mode: 'WALK', displayName: null, routeShortName: null, distance: 99 })
  assert.deepEqual([walk.distanceM, walk.stops, walk.fromName, walk.toName, walk.platform], [99, null, null, null, null])
  const capped = toSegment({ ...leg, displayName: '', routeShortName: '月'.repeat(51), headsign: '月'.repeat(201),
    from: { name: 'START', track: '月'.repeat(21), scheduledTrack: '3' }, to: { name: '月'.repeat(201) } })
  assert.deepEqual([capped.line.length, capped.headsign.length, capped.fromName, capped.platform.length, capped.toName.length], [50, 200, null, 20, 200])
  assert.throws(() => toSegment({ ...leg, legGeometry: { points: '', precision: 6 } }))
})

test('finds the next weekday in the trip timezone across weekends and DST', () => {
  for (const now of ['2027-03-26T18:00Z', '2027-03-27T10:00Z', '2027-03-28T10:00Z']) {
    const window = queryWindow('weekdayDaytime', 'Europe/Vienna', new Date(now))
    assert.equal(window.date, '2027-03-29')
    assert.equal(window.start.toISOString(), '2027-03-29T08:00:00.000Z')
    assert.equal(window.end.toISOString(), '2027-03-29T10:00:00.000Z')
  }
  assert.equal(queryWindow('weekdayDaytime', 'Europe/Vienna', new Date('2027-03-25T12:00Z')).start.toISOString(), '2027-03-26T09:00:00.000Z')
  assert.equal(queryWindow('weekdayDaytime', 'Pacific/Kiritimati', new Date('2027-03-29T11:00Z')).start.toISOString(), '2027-03-30T20:00:00.000Z')
})

function journey(displayName, minute, duration, patch = {}) {
  const departure = new Date(Date.UTC(2027, 2, 29, 8, minute))
  const arrival = new Date(+departure + duration * 60_000)
  const startTime = departure.toISOString()
  return { duration: duration * 60, startTime, endTime: arrival.toISOString(),
    legs: [{ ...leg, displayName, ...patch }] }
}

test('filters departures, ranks medians, chooses the earliest tied representative, and caps the result at three', () => {
  const window = queryWindow('weekdayDaytime', 'Europe/Vienna', new Date('2027-03-28T10:00Z'))
  const options = groupJourneys([
    journey('22', 30, 20, { headsign: 'later' }), journey('22', 10, 10, { headsign: 'earlier' }),
    journey('22', 120, 1), journey('22', -1, 1), journey('23', 0, 5),
    journey('24', 50, 20), journey('25', 60, 25),
    journey('walk', 5, 1, { mode: 'WALK' }),
    { ...journey('long', 15, 2), legs: Array(17).fill(leg) },
  ], window)
  assert.deepEqual(options.map(x => [x.segments[0].line, x.durationMin, x.departuresInWindow]), [['23', 5, 1], ['22', 15, 2], ['24', 20, 1]])
  assert.equal(options[1].segments[0].headsign, 'earlier')
  assert.equal(formatWeekdayHeadway(1), '此時段僅 1 班')
  assert.match(formatWeekdayHeadway(2), /約每 60 分一班/)
})

test('uses scheduled times for planning and realtime departures for the current search', () => {
  const planned = queryWindow('weekdayDaytime', 'Europe/Vienna', new Date('2027-03-28T10:00Z'))
  const now = queryWindow('now', 'Europe/Vienna', planned.start)
  const delayed = journey('22', 123, 8, {
    scheduledStartTime: '2027-03-29T09:40:00Z', scheduledEndTime: '2027-03-29T09:54:00Z',
  })
  assert.equal(groupJourneys([delayed], planned)[0].durationMin, 14)
  assert.deepEqual(groupJourneys([delayed], now), [])
  assert.equal(formatNowDepartures(now, groupJourneys([journey('22', 25, 10)], now)[0].departures),
    '依 03/29 10:00 查詢 · 接下來 10:25 出發')
})

test('counts distinct trips with identical times while deduplicating a repeated trip', () => {
  const window = queryWindow('weekdayDaytime', 'Europe/Vienna', new Date('2027-03-28T10:00Z'))
  const first = journey('22', 30, 20, { tripId: 'a' })
  const second = journey('22', 30, 20, { tripId: 'b' })
  assert.equal(groupJourneys([first, first, second], window)[0].departuresInWindow, 2)
})
