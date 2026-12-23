import assert from 'node:assert/strict'
import test from 'node:test'
import { Timestamp } from 'firebase/firestore'
import { makeTripBackup, optionWriteBatches, readBackupTimestamp, remapTripBackup, validateTripBackup } from '../src/trips/trip-json.ts'
import { mapFile } from '../src/offline/regions.ts'

const early = new Timestamp(1_900_000_000, 100_000)
const later = new Timestamp(1_900_000_000, 200_000)
const edited = { updatedAt: early, updatedBy: 'fictional-owner' }
const region = { name: '星港離線區', bbox: [11, 23, 12, 24], file: '/tiles/fictional.pmtiles', sizeBytes: 100, builtAt: '2026-12-05T08:00:00Z' }
const place = (id, name, category, dayId) => ({
  id, name, category, dayId, lat: 23, lng: 11, order: 1, plannedTime: '12:00', stayMinutes: 30,
  note: '星光下散步', hours: '中午', price: '100', links: [{ label: '場館', url: 'https://fixture.example/place' }],
  checkInDate: null, checkOutDate: null, ...edited,
})
const route = (from, to, primary) => ({
  id: from + '_' + to, fromPlaceId: from, toPlaceId: to, primaryOptionId: primary,
  draftKind: 'walk', draftPolyline: '????', draftDurationMin: 4, draftDistanceM: 150, draftFetchedAt: early, ...edited,
})
const option = (id, legId, createdAt) => ({
  id, legId, createdAt, kind: 'walk', manualMode: null, routeEdited: false, timeSource: 'transitous', queryBasis: null, queryDate: null,
  fetchedAt: later, lastDeparture: null, lastDepartureDate: null, departuresInWindow: null, fare: '', note: id, googleMapsUrl: null,
  distanceM: 150, durationMin: 4, ...edited,
  segments: [{ mode: 'walk', line: null, headsign: null, fromName: '虛構入口', toName: '虛構出口', platform: null, stops: null,
    durationMin: 4, distanceM: 150, polyline: '????' }],
})
const fixture = () => ({
  trip: { name: '星港行程', timezone: 'Asia/Taipei', startDate: '2027-02-10', endDate: '2027-02-12',
    offlineRegions: [region], countries: ['AT', 'DE'], ownerUid: 'fictional-owner', status: 'archived', archivedAt: early, photosPurged: true },
  days: [{ id: 'd', title: '散步', date: '2027-02-11', color: '#00aa00', order: 0 }],
  places: [place('a', '星港廣場', 'sight', 'd'), place('b', '月港咖啡', 'cafe', null)],
  legs: [route('a', 'b', 'a-primary'), route('b', 'a', null)],
  legOptions: [option('a-primary', 'a_b', later), option('b-tail', 'b_a', later),
    option('z-first', 'a_b', early), option('c-tied', 'a_b', early), option('b-first', 'b_a', early)],
})

test('old map links import and export as canonical URLs without rejecting polar places', () => {
  const source = fixture()
  source.places[0].lat = 86
  const file = mapFile('fictional')
  const exported = makeTripBackup(source)
  assert.deepEqual(exported.trip.offlineRegions, [{ ...region, file }])
  exported.trip.offlineRegions = [region, { ...region, label: '星港', file, builtAt: '2026-12-07T00:00:00Z' }]
  const { backup } = validateTripBackup(exported)
  assert.equal(backup.places[0].lat, 86)
  assert.deepEqual(backup.trip.offlineRegions, [exported.trip.offlineRegions[1]])
  assert.deepEqual(source.trip.offlineRegions, [region])
})

test('round-trips the trip content with new IDs and server-created option timestamps', () => {
  const first = makeTripBackup(fixture(), new Date('2026-12-05T01:00:00Z'))
  assert.equal(first.trip.ownerUid, undefined)
  assert.equal(first.trip.status, undefined)
  assert.deepEqual(first.trip.countries, ['AT', 'DE'])
  assert.equal(first.places[0].updatedBy, undefined)
  assert.equal(first.places[0].photos, undefined)
  assert(early.isEqual(readBackupTimestamp(first.legs[0].draftFetchedAt)))
  assert(later.isEqual(readBackupTimestamp(first.legOptions[0].fetchedAt)))

  const parsed = validateTripBackup(JSON.parse(JSON.stringify(first)))
  assert.deepEqual(parsed.movedPlaces, [])
  let sequence = 0
  const remapped = remapTripBackup(parsed.backup, kind => kind + '-' + ++sequence)
  const batches = optionWriteBatches(remapped.legOptions, 8)
  for (const batch of batches) assert.equal(new Set(batch.map(row => row.legId)).size, batch.length)
  const second = makeTripBackup({
    ...remapped,
    legs: remapped.legs.map(leg => ({ ...leg, draftFetchedAt: readBackupTimestamp(leg.draftFetchedAt), ...edited })),
    legOptions: batches.flatMap((batch, index) => batch.map(option => ({
      ...option, fetchedAt: readBackupTimestamp(option.fetchedAt), createdAt: new Timestamp(1_900_000_010 + index, 0), ...edited,
    }))),
  }, new Date('2026-12-05T02:00:00Z'))
  const oldIds = new Map()
  for (const kind of ['days', 'places', 'legs']) {
    remapped[kind].forEach((row, index) => oldIds.set(row.id, first[kind][index].id))
  }
  remapped.legOptions.forEach((row, index) => oldIds.set(row.id, first.legOptions[index].id))
  const old = id => id === null ? null : oldIds.get(id)
  for (const prior of first.legs) {
    const next = second.legs.find(leg => old(leg.id) === prior.id)
    assert.equal(old(next.primaryOptionId), prior.primaryOptionId)
    assert.deepEqual(second.legOptions.filter(row => row.legId === next.id).map(row => old(row.id)),
      first.legOptions.filter(row => row.legId === prior.id).map(row => row.id))
  }
  const ordered = rows => rows.slice().sort((a, b) => a.id.localeCompare(b.id))
  function normalize(backup, ids) {
    const id = value => value === null ? null : ids(value)
    return {
      ...backup, exportedAt: undefined,
      days: ordered(backup.days.map(day => ({ ...day, id: id(day.id) }))),
      places: ordered(backup.places.map(place => ({ ...place, id: id(place.id), dayId: id(place.dayId) }))),
      legs: ordered(backup.legs.map(leg => ({ ...leg, id: id(leg.id), fromPlaceId: id(leg.fromPlaceId), toPlaceId: id(leg.toPlaceId),
        primaryOptionId: id(leg.primaryOptionId) }))),
      legOptions: ordered(backup.legOptions.map(option => ({ ...option, id: id(option.id), createdAt: undefined, legId: id(option.legId) }))),
    }
  }
  assert.deepEqual(normalize(first, id => id), normalize(second, oldIds.get.bind(oldIds)))
})

test('version 1 backups without countries remain readable and malformed country lists fail validation', () => {
  const backup = makeTripBackup(fixture())
  delete backup.trip.countries
  assert.deepEqual(validateTripBackup(backup).backup.trip.countries, [])
  assert.equal(Object.hasOwn(backup.trip, 'countries'), false)
  for (const countries of [null, ['at'], ['ZZ'], ['AT', 'AT'], ['AT', 1], Array(11).fill('AT')]) {
    assert.throws(() => validateTripBackup({ ...backup, trip: { ...backup.trip, countries } }), /trip\.countries/)
  }
})

test('moves a place with a missing day to candidates and reports the move', () => {
  const backup = makeTripBackup(fixture())
  backup.places[0].dayId = 'deleted'
  const result = validateTripBackup(backup)
  assert.deepEqual(result.movedPlaces, ['星港廣場'])
  assert.equal(result.backup.places[0].dayId, null)
  assert.equal(backup.places[0].dayId, 'deleted')
})

test('rejects invalid input by field before IDs or writes can be allocated', () => {
  const cases = [
    [(file) => { file.version = 2 }, /匯入檔\.version/],
    [(file) => { file.trip.memberUids = [] }, /trip\.memberUids/],
    [(file) => { file.trip.offlineRegions[0].file = '/../fictional.pmtiles' }, /trip\.offlineRegions/],
    [(file) => { file.days[0].date = '2027-02-29' }, /days\[0\]\.date/],
    [(file) => { file.days.push(file.days[0]) }, /days\[1\]\.id.*重複/],
    [(file) => { file.places[0].links[0].url = 'file:///fixture' }, /places\[0\]\.links/],
    [(file) => { file.places[0].category = 'lodging' }, /places\[0\]\.dayId/],
    [(file) => { file.legs[0].fromPlaceId = 'missing' }, /legs\[0\]\.fromPlaceId/],
    [(file) => { file.legs[0].id = 'wrong' }, /legs\[0\]\.id/],
    [(file) => { file.legs[0].primaryOptionId = 'b-first' }, /legs\[0\]\.primaryOptionId/],
    [(file) => { file.legOptions[0].segments[0].stops = -2 }, /legOptions\[0\]\.segments/],
    [(file) => { file.legOptions[0].legId = 'unknown' }, /legOptions\[0\]\.legId/],
    [(file) => { file.legOptions[0].createdAt = '2027-02-29T00:00:00.000Z' }, /legOptions\[0\]\.createdAt/],
    [(file) => { file.legOptions[0].note = '字'.repeat(5001) }, /legOptions\[0\]\.note/],
  ]
  for (const [mutate, expected] of cases) {
    const backup = structuredClone(makeTripBackup(fixture()))
    mutate(backup)
    let allocated = 0
    assert.throws(() => remapTripBackup(validateTripBackup(backup).backup, () => String(++allocated)), expected)
    assert.equal(allocated, 0)
  }
})

test('caps each options batch and writes no two options of one leg in the same commit', () => {
  const first = Array.from({ length: 10 }, (_, index) => ({ legId: 'route-' + index, label: 'A' }))
  const second = first.map(option => ({ ...option, label: 'B' }))
  const result = optionWriteBatches([...first, ...second], 8)
  assert.deepEqual(result.map(batch => batch.length), [8, 2, 8, 2])
  assert.deepEqual(result.flat().filter(option => option.legId === 'route-9').map(option => option.label), ['A', 'B'])
})
