import assert from 'node:assert/strict'
import test from 'node:test'
import { decodePolyline, encodePolyline, needsWalkingRoute, routeDistance, storePolyline } from '../src/legs/polyline.ts'
import { formatNowDepartures, formatWeekdayHeadway, groupJourneys, queryWindow, rankTransitOptions, segmentMode, toSegment } from '../src/legs/journeys.ts'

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

test('preserves every point of a short walking polyline at precision six', () => {
  const corners = [
    { lat: 10.0000000, lng: 20.0000000 }, { lat: 10.0000104, lng: 20.0001001 },
    { lat: 10.0000224, lng: 20.0001201 }, { lat: 10.0000200, lng: 20.0002000 },
  ]
  assert.deepEqual(decodePolyline(storePolyline(corners)), [
    { lat: 10, lng: 20 }, { lat: 10.00001, lng: 20.0001 },
    { lat: 10.000022, lng: 20.00012 }, { lat: 10.00002, lng: 20.0002 },
  ])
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

test('filters departures, ranks medians, chooses the earliest tied representative, and retains all groups', () => {
  const window = queryWindow('weekdayDaytime', 'Europe/Vienna', new Date('2027-03-28T10:00Z'))
  const options = groupJourneys([
    journey('22', 30, 20, { headsign: 'later' }), journey('22', 10, 10, { headsign: 'earlier' }),
    journey('22', 120, 1), journey('22', -1, 1), journey('23', 0, 5),
    journey('24', 50, 20), journey('25', 60, 25),
    journey('walk', 5, 1, { mode: 'WALK' }),
    { ...journey('long', 15, 2), legs: Array(17).fill(leg) },
  ], window)
  assert.deepEqual(options.map(x => [x.segments[0].line, x.durationMin, x.departuresInWindow]),
    [['23', 5, 1], ['22', 15, 2], ['24', 20, 1], ['25', 25, 1]])
  assert.equal(options[1].segments[0].headsign, 'earlier')
  assert.equal(formatWeekdayHeadway(1), '此時段僅 1 班')
  assert.match(formatWeekdayHeadway(2), /約每 60 分一班/)
})

test('groups trains by the leading letters and exact station names, preserving numeric and representative labels', () => {
  const window = queryWindow('weekdayDaytime', 'Europe/Vienna', new Date('2027-03-28T10:00Z'))
  const from = { name: '星港 Hbf' }
  const to = { name: '月港 Hbf' }
  const train = { mode: 'REGIONAL_RAIL', from, to }
  const options = groupJourneys([
    journey('EC 115', 10, 40, train), journey('ec 117', 70, 40, train),
    journey('RJX 65', 15, 42, { ...train, mode: 'HIGHSPEED_RAIL' }),
    journey('EC 119', 25, 43, { ...train, from: { name: '星港 Hauptbahnhof' } }),
    journey('EC 121', 30, 44, { ...train, to: { name: '月港 Hauptbahnhof' } }),
    ...[0, 30, 60, 90].map(minute => journey('3', minute, 15, { ...train, mode: 'SUBURBAN', routeShortName: '3' })),
    journey('', 20, 45, { ...train, routeShortName: 'RE5 (79015)' }),
    journey('RE5 (79019)', 80, 45, train),
    journey('840', 15, 50), journey('840', 50, 50),
  ], window)
  assert.deepEqual(options.map(x => [x.segments[0].line, x.departuresInWindow]), [
    ['3', 4], ['EC 115', 2], ['RJX 65', 1], ['EC 119', 1], ['EC 121', 1], ['RE5 (79015)', 2], ['840', 2],
  ])
  assert.equal(options[3].segments[0].fromName, '星港 Hauptbahnhof')
  assert.equal(options[4].segments[0].toName, '月港 Hauptbahnhof')
})

test('sorts all options and annotates ties and slower trips only when a walk draft has a duration', () => {
  const options = [13, 9, 15, 10, 6].map(durationMin => ({ durationMin }))
  const summarize = (draftKind, draftDurationMin) => rankTransitOptions(options, { draftKind, draftDurationMin })
    .map(({ option, slowerThanWalkMinutes }) => [option.durationMin, slowerThanWalkMinutes])
  assert.deepEqual(summarize('walk', 9.6), [[6, null], [9, null], [10, 10], [13, 10], [15, 10]])
  for (const [kind, time] of [['walk', null], ['straight', 9.6], ['pending', null]]) {
    assert.deepEqual(summarize(kind, time), [[6, null], [9, null], [10, null], [13, null], [15, null]])
  }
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
