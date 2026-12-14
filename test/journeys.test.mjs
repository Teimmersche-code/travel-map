import assert from 'node:assert/strict'
import test from 'node:test'
import { decodePolyline, encodePolyline, needsWalkingRoute, routeDistance, storePolyline } from '../src/legs/polyline.ts'
import { formatNowDepartures, formatWeekdayHeadway, formatWeekdayQuery, groupJourneys, noTransitResults, queryWindow, rankTransitOptions, segmentMode, toSegment } from '../src/legs/journeys.ts'
import { placeTimezone } from '../src/legs/place-timezone.ts'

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

test('uses the departure coordinates ahead of the trip fallback timezone', async () => {
  for (const [lat, lng, expected] of [
    [47.805528, 13.042019, 'Europe/Vienna'],
    [48.14023, 11.55865, 'Europe/Berlin'],
    [47.841, 12.981, 'Europe/Berlin'],
    [25.033, 121.565, 'Asia/Taipei'],
    [0, 0, 'Asia/Taipei'],
    [101, 121, 'Asia/Taipei'],
  ]) {
    assert.equal(await placeTimezone({ lat, lng }, 'Asia/Taipei'), expected)
  }
  const now = new Date('2026-12-02T16:30Z')
  const [salzburg, taipei] = await Promise.all([
    placeTimezone({ lat: 47.805528, lng: 13.042019 }, 'Europe/Berlin'),
    placeTimezone({ lat: 25.033, lng: 121.565 }, 'Europe/Berlin'),
  ])
  assert.equal(queryWindow('weekdayDaytime', salzburg, now).start.toISOString(), '2026-12-03T09:00:00.000Z')
  assert.equal(queryWindow('weekdayDaytime', taipei, now).start.toISOString(), '2026-12-04T02:00:00.000Z')
})

test('shows distinct no-results guidance and includes the local date and time zone in result labels', () => {
  const time = new Date('2026-12-02T23:05Z')
  const now = queryWindow('now', 'Europe/Vienna', time)
  const weekday = queryWindow('weekdayDaytime', 'Europe/Vienna', time)
  assert.deepEqual(noTransitResults(now), [
    '現在起 2 小時內查無班次（依 12/3（四） 00:05 當地時間）。可改按「查詢大眾運輸」看平日白天班次。',
  ])
  assert.match(noTransitResults(weekday).join(' '), /步行 15 分內可能沒有車站/)
  assert.equal(formatWeekdayQuery(weekday.date, weekday.timezone), '依 12/4（五）平日 10:00–12:00 · Europe/Vienna')
})

function journey(displayName, minute, duration, patch = {}) {
  const departure = new Date(Date.UTC(2027, 2, 29, 8, minute))
  const arrival = new Date(+departure + duration * 60_000)
  const startTime = departure.toISOString()
  const endTime = arrival.toISOString()
  return { duration: duration * 60, startTime, endTime,
    legs: [{ ...leg, displayName, duration: duration * 60, scheduledStartTime: startTime, scheduledEndTime: endTime, ...patch }] }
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
  assert.deepEqual(options.map(({ representative, departuresInWindow }) =>
    [representative.segments[0].line, representative.durationMin, departuresInWindow]),
    [['23', 5, 1], ['22', 15, 2], ['24', 20, 1], ['25', 25, 1]])
  assert.equal(options[1].representative.segments[0].headsign, 'earlier')
  assert.equal(formatWeekdayHeadway(1), '10–12 時僅 1 班')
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
  assert.deepEqual(options.map(({ representative, departuresInWindow }) => [representative.segments[0].line, departuresInWindow]), [
    ['3', 4], ['EC 115', 2], ['RJX 65', 1], ['EC 119', 1], ['EC 121', 1], ['RE5 (79015)', 2], ['840', 2],
  ])
  assert.equal(options[3].representative.segments[0].fromName, '星港 Hauptbahnhof')
  assert.equal(options[4].representative.segments[0].toName, '月港 Hauptbahnhof')
})

test('sorts groups and compares the representative duration against a walking draft', () => {
  const options = [13, 9, 15, 10, 6].map(durationMin => ({ representative: { durationMin }, variants: [{ durationMin: 30 }] }))
  const summarize = (draftKind, draftDurationMin) => rankTransitOptions(options, { draftKind, draftDurationMin })
    .map(({ option, slowerThanWalkMinutes }) => [option.representative.durationMin, slowerThanWalkMinutes])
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
  assert.equal(groupJourneys([delayed], planned)[0].representative.durationMin, 14)
  assert.deepEqual(groupJourneys([delayed], now), [])
  assert.equal(formatNowDepartures(now, groupJourneys([journey('22', 25, 10)], now)[0].representative.departures),
    '依 3/29（一） 10:00（Europe/Vienna）查詢 · 接下來 10:25 出發')
})

test('counts distinct trips with identical times while deduplicating a repeated trip', () => {
  const window = queryWindow('weekdayDaytime', 'Europe/Vienna', new Date('2027-03-28T10:00Z'))
  const first = journey('22', 30, 20, { tripId: 'a' })
  const second = journey('22', 30, 20, { tripId: 'b' })
  assert.equal(groupJourneys([first, first, second], window)[0].departuresInWindow, 2)
})

const planning = queryWindow('weekdayDaytime', 'Europe/Vienna', new Date('2027-03-28T10:00Z'))
const rail = { mode: 'LONG_DISTANCE', from: { name: '星港 Hbf' }, to: { name: '月港 Hbf' } }

function joinJourney(...parts) {
  return { startTime: parts[0].startTime, endTime: parts.at(-1).endTime,
    duration: (Date.parse(parts.at(-1).endTime) - Date.parse(parts[0].startTime)) / 1000,
    legs: parts.flatMap(part => part.legs) }
}

function arrivalVariants(train, minute) {
  return [joinJourney(train, journey('5', minute, 5, { tripId: `bus-${minute}` })),
    joinJourney(train, journey(null, minute, 15, { mode: 'WALK', routeShortName: null }))]
}

test('groups EC 115 with bus 5 or walking into two variants of one main trip', () => {
  const train = journey('EC 115', 10, 40, { ...rail, tripId: 'ec-115' })
  const [byBus, byFoot] = arrivalVariants(train, 50)
  const options = groupJourneys([byFoot, byBus, byBus, journey('EC 117', 120, 40, { ...rail, tripId: 'excluded' })], planning)
  assert.equal(options.length, 1)
  const [{ representative, variants, departuresInWindow }] = options
  assert.equal(departuresInWindow, 1)
  assert.deepEqual(representative.segments.map(segment => segment.line), ['EC 115', '5'])
  assert.equal(representative.departures.length, 1)
  assert.deepEqual(variants.map(variant => variant.durationMin), [55])
  assert.deepEqual(variants[0].segments.map(segment => segment.mode), ['train', 'walk'])
})

test('counts two RE main trips across two variants using scheduled boarding times when trip IDs are missing', () => {
  const options = groupJourneys([
    ...arrivalVariants(journey('RE 15', 10, 40, rail), 50),
    ...arrivalVariants(journey('RE 19', 70, 40, rail), 110),
  ], planning)
  assert.equal(options.length, 1)
  const [{ representative, variants, departuresInWindow }] = options
  assert.equal(departuresInWindow, 2)
  assert.equal(representative.departures.length, 2)
  assert.deepEqual(variants.map(variant => variant.departures.length), [2])
})

test('uses the main train boarding station even when another train is reached via U5', () => {
  const options = groupJourneys([
    journey('WB 965', 10, 40, rail),
    joinJourney(journey('U5', 24, 6, { mode: 'SUBWAY' }), journey('WB 965', 30, 35, { ...rail, from: { name: '星港 Ost' } })),
  ], planning)
  assert.deepEqual(options.map(({ representative, departuresInWindow }) =>
    [representative.segments[representative.mainSegmentIndex].fromName, departuresInWindow]), [['星港 Hbf', 1], ['星港 Ost', 1]])
})

test('groups 840 by scheduled ride duration and selects the earlier leg when tied', () => {
  const options = groupJourneys([
    joinJourney(journey('840', 15, 6, { duration: 1 }), journey('1', 21, 6)),
    joinJourney(journey('840', 50, 6, { duration: 2 }),
      journey('2', 56, 6, { scheduledStartTime: undefined, scheduledEndTime: undefined })),
  ], planning)
  assert.equal(options.length, 1)
  assert.equal(options[0].departuresInWindow, 2)
  assert.deepEqual([options[0].representative, ...options[0].variants].map(variant =>
    variant.segments[variant.mainSegmentIndex].line), ['840', '840'])
})

test('breaks equal variant medians by departure count and then earliest departure', () => {
  const train = (minute, id) => journey('EC 115', minute, 40, { ...rail, tripId: id })
  const connect = (minute, bus) => joinJourney(train(minute, `ec-${minute}`), journey(bus, minute + 40, 5))
  const now = queryWindow('now', planning.timezone, planning.start)
  const [option] = groupJourneys([connect(5, '4'), connect(15, '5'), connect(50, '5'), connect(10, '6'), connect(45, '6')], now)
  assert.equal(option.representative.segments[1].line, '6')
  assert.deepEqual(option.variants.map(variant => variant.segments[1].line), ['5', '4'])
  assert.equal(formatNowDepartures(now, option.representative.departures), '依 3/29（一） 10:00（Europe/Vienna）查詢 · 接下來 10:10、10:45 出發')
  assert.equal(formatNowDepartures(now, option.variants[0].departures), '依 3/29（一） 10:00（Europe/Vienna）查詢 · 接下來 10:15、10:50 出發')
})
