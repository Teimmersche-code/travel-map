import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, beforeEach, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import {
  arrayRemove, arrayUnion, Bytes, collection, deleteDoc, deleteField, doc, FieldPath, getCountFromServer, getDoc, getDocs, getDocsFromCache, getDocsFromServer,
  query, serverTimestamp, setDoc, setLogLevel, Timestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore'
import { readPhotosForDeletion, synchronizePhotos } from '../../src/photos/cache.ts'
import { deletePlaceCascade, deleteTripCascade } from '../../src/firebase/cascade.ts'

const rules = await readFile(new URL('../../firestore.rules', import.meta.url), 'utf8')
const [owner] = JSON.parse(rules.match(/function tripCreators\(\)\s*\{\s*return (\[[^\]]+\])/)[1])
const guest = 'fictional-guest'
const outsider = 'fictional-outsider'
const code = 'AAAAAAAAAAAAAAAAAAAAAQ'
const otherCode = 'BBBBBBBBBBBBBBBBBBBBBA'
const thirdCode = 'CCCCCCCCCCCCCCCCCCCCCA'
const week = 7 * 86400000
const makeDay = () => ({ title: '星港散步', date: null, color: '#22aaBB', order: 0 })
const makePlace = (uid = owner) => ({
  name: '月光展館', lat: 12, lng: 34, category: 'sight', dayId: null, order: 0,
  plannedTime: null, stayMinutes: null, note: '', hours: '', price: '', links: [],
  checkInDate: null, checkOutDate: null, updatedBy: uid, updatedAt: serverTimestamp(),
})
const makePhoto = (uid = owner) => ({
  data: Bytes.fromUint8Array(Uint8Array.of(0xff, 0xd8)), width: 1280, height: 960,
  caption: '', order: 0, createdAt: serverTimestamp(), createdBy: uid, updatedAt: serverTimestamp(),
})
const makeLeg = (uid = owner) => ({
  fromPlaceId: 'a', toPlaceId: 'b', draftKind: 'pending', draftPolyline: null,
  draftDurationMin: null, draftDistanceM: null, draftFetchedAt: null,
  updatedAt: serverTimestamp(), updatedBy: uid,
})
const makeSegment = () => ({
  mode: 'walk', line: null, headsign: null, fromName: null, toName: null, platform: null,
  stops: null, durationMin: null, distanceM: null, polyline: '????',
})
const makeOption = (uid = owner) => ({
  legId: 'a_b', kind: 'walk', manualMode: null, segments: [makeSegment()], durationMin: null,
  distanceM: null, timeSource: 'transitous', routeEdited: false, queryBasis: null,
  queryDate: null, departuresInWindow: null, fetchedAt: null, lastDeparture: null,
  lastDepartureDate: null, fare: '', googleMapsUrl: null, note: '', createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(), updatedBy: uid,
})
let env
const login = (uid, provider = 'google.com') => env.authenticatedContext(uid, {
  firebase: { sign_in_provider: provider, identities: {} },
}).firestore()
const trip = (db, id = 'fictional-trip') => doc(db, 'trips', id)
const photos = db => collection(trip(db), 'places/p/photos')
const photo = (db, id = 'photo') => doc(photos(db), id)
const invite = (db, token = code) => doc(trip(db), 'invites', token)
const seed = operation => env.withSecurityRulesDisabled(ctx => operation(ctx.firestore()))
const seedPhotoPlace = () => seed(db => setDoc(doc(trip(db), 'places/p'), makePlace()))
const makeTrip = (uid = owner) => ({
  name: '星港散步', startDate: null, endDate: null, timezone: 'Asia/Taipei', ownerUid: uid,
  memberUids: [uid], memberNames: { [uid]: '北辰' }, memberAuth: { [uid]: 'google' },
  memberLastSeen: { [uid]: serverTimestamp() }, lastJoinCode: null, offlineRegions: [],
  status: 'active', archivedAt: null, photosPurged: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
})
const makeInvite = (start = Date.now()) => ({
  createdBy: owner, createdAt: Timestamp.fromMillis(start), expiresAt: Timestamp.fromMillis(start + week),
})
const joining = (uid, token = code, method = 'code') => ({
  memberUids: arrayUnion(uid), lastJoinCode: token,
  ['memberNames.' + uid]: '旅伴', ['memberAuth.' + uid]: method, ['memberLastSeen.' + uid]: serverTimestamp(),
})
function commitJoin(ref, fields, consumedCode) {
  const batch = writeBatch(ref.firestore)
  batch.update(ref, fields)
  batch.delete(doc(ref, 'invites', consumedCode))
  return batch.commit()
}
function join(uid = guest, token = code, method = 'code') {
  const db = login(uid, method === 'code' ? 'anonymous' : 'google.com')
  return commitJoin(trip(db), joining(uid, token, method), token)
}
const issue = token => setDoc(invite(login(owner), token), makeInvite())
const remove = uid => ({
  memberUids: arrayRemove(uid), ['memberNames.' + uid]: deleteField(),
  ['memberAuth.' + uid]: deleteField(), ['memberLastSeen.' + uid]: deleteField(),
})
before(async () => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
  setLogLevel('silent')
  env = await initializeTestEnvironment({ projectId: 'demo-travel-map', firestore: { host: '127.0.0.1', port: 8080, rules } })
})
after(async () => { await env?.cleanup() })
beforeEach(async () => {
  await env.clearFirestore()
  await seed(async db => {
    const batch = writeBatch(db)
    batch.set(trip(db), makeTrip()).set(invite(db), makeInvite())
    await batch.commit()
  })
})

const profile = (db, uid) => doc(db, 'users', uid)
const profileData = (name = '星旅人') => ({ name, updatedAt: serverTimestamp() })

test('Google and anonymous identities can get, create and update their own profiles without trips', async () => {
  for (const [uid, provider] of [[outsider, 'google.com'], [guest, 'anonymous']]) {
    const db = login(uid, provider)
    const ref = profile(db, uid)
    assert.equal((await assertSucceeds(getDoc(ref))).exists(), false)
    await assertSucceeds(setDoc(ref, profileData('星'.repeat(60))))
    await assertSucceeds(updateDoc(ref, { ...profileData(), avatar: 'p03' }))
    assert.equal((await assertSucceeds(getDoc(ref))).get('avatar'), 'p03')
    await assertFails(getDocs(collection(db, 'users')))
    await assertFails(deleteDoc(ref))
  }
})

test('other users, fellow travelers and signed-out clients cannot read or write profiles', async () => {
  await join()
  const ownerDb = login(owner)
  await setDoc(profile(ownerDb, owner), profileData())
  for (const db of [login(outsider), login(guest, 'anonymous'), env.unauthenticatedContext().firestore()]) {
    const ref = profile(db, owner)
    await assertFails(getDoc(ref))
    await assertFails(updateDoc(ref, profileData()))
    await assertFails(setDoc(ref, profileData()))
    await assertFails(setDoc(profile(db, 'fictional-new'), profileData()))
  }
})

test('profile creation and replacement reject extra or missing fields, invalid names, avatars and timestamps', async () => {
  const ref = profile(login(guest, 'anonymous'), guest)
  const invalid = [
    { ...profileData(), extra: true }, { updatedAt: serverTimestamp() }, profileData(''), profileData('星'.repeat(61)),
    ...['p03-c2', 'p1', 'p100', 'x03', null].map(avatar => ({ ...profileData(), avatar })),
    { name: '星旅人' }, { ...profileData(), updatedAt: Timestamp.fromMillis(0) },
  ]
  for (const data of invalid) await assertFails(setDoc(ref, data))
  await setDoc(ref, profileData())
  for (const data of invalid) await assertFails(setDoc(ref, data))
})

test('joining, consuming an invitation and creating a profile succeed or fail together', async () => {
  const db = login(guest, 'anonymous')
  const ref = profile(db, guest)
  const commit = () => writeBatch(db).update(trip(db), joining(guest)).delete(invite(db))
    .set(ref, profileData('旅伴')).commit()
  const ownerDb = login(owner)
  await seed(admin => setDoc(invite(admin), makeInvite(Date.now() - 2 * week)))
  await assertFails(commit())
  assert.equal((await getDoc(ref)).exists(), false)
  assert.deepEqual((await getDoc(trip(ownerDb))).get('memberUids'), [owner])
  assert.equal((await getDoc(invite(ownerDb))).exists(), true)
  await deleteDoc(invite(ownerDb))
  await issue(code)
  await assertSucceeds(commit())
  assert.equal((await getDoc(ref)).get('name'), '旅伴')
  assert.equal((await getDoc(trip(db))).get('memberNames.' + guest), '旅伴')
  assert.equal((await getDoc(invite(db))).exists(), false)
})

test('profile and multiple trip copies update atomically, including rejection if one trip is archived', async () => {
  const db = login(owner)
  const ref = profile(db, owner)
  const trips = [trip(db), trip(db, 'second-trip')]
  await setDoc(trips[1], makeTrip())
  const save = (name, avatar) => {
    const batch = writeBatch(db).set(ref, { ...profileData(name), avatar })
    for (const target of trips) {
      batch.update(target, { ['memberNames.' + owner]: name, ['memberAvatars.' + owner]: avatar })
    }
    return batch.commit()
  }
  await assertSucceeds(save('星旅人', 'p03'))
  await updateDoc(trips[1], { status: 'archived', archivedAt: serverTimestamp(), updatedAt: serverTimestamp() })
  await assertFails(save('月旅人', 'p04'))
  const saved = await getDoc(ref)
  assert.equal(saved.get('name'), '星旅人')
  assert.equal(saved.get('avatar'), 'p03')
  for (const target of trips) {
    const copy = await getDoc(target)
    assert.equal(copy.get('memberNames.' + owner), '星旅人')
    assert.equal(copy.get('memberAvatars.' + owner), 'p03')
  }
})

test('a successful join consumes the invitation', async () => {
  await assertSucceeds(join())
  const db = login(owner)
  assert.deepEqual((await getDoc(trip(db))).data().memberUids, [owner, guest])
  assert.equal((await getDoc(invite(db))).exists(), false, 'a used invite must be absent')
})

const tenCountries = ['AT', 'DE', 'CZ', 'SK', 'HU', 'SI', 'FR', 'IT', 'GB', 'US']
const invalidCountries = [['at'], ['AUT'], [4], [...tenCountries, 'JP'], 'AT', [...tenCountries.slice(0, 9), 4]]

test('trip creation accepts omitted, empty and valid country lists and rejects invalid lists', async () => {
  const db = login(owner)
  await assertSucceeds(setDoc(trip(db, 'no-countries'), makeTrip()))
  await assertSucceeds(setDoc(trip(db, 'empty-countries'), { ...makeTrip(), countries: [] }))
  await assertSucceeds(setDoc(trip(db, 'ten-countries'), { ...makeTrip(), countries: tenCountries }))
  for (const [index, countries] of invalidCountries.entries()) {
    await assertFails(setDoc(trip(db, `invalid-country-${index}`), { ...makeTrip(), countries }))
  }
})

test('active members can change countries with other metadata and archived members cannot', async () => {
  await assertSucceeds(join())
  const ownerTrip = trip(login(owner))
  const guestTrip = trip(login(guest, 'anonymous'))
  const updateCountries = (ref, countries) => updateDoc(ref, { countries, updatedAt: serverTimestamp() })
  await assertSucceeds(updateCountries(ownerTrip, []))
  await assertSucceeds(updateDoc(guestTrip, { name: '月港散步', countries: tenCountries, updatedAt: serverTimestamp() }))
  for (const countries of invalidCountries) await assertFails(updateCountries(guestTrip, countries))
  await assertFails(updateCountries(guestTrip, deleteField()))
  await assertSucceeds(updateDoc(ownerTrip, { status: 'archived', archivedAt: serverTimestamp(), updatedAt: serverTimestamp() }))
  await assertFails(updateCountries(ownerTrip, []))
  await assertFails(updateCountries(guestTrip, []))
})

test('only an allowlisted Google identity can create a trip with itself as sole owner', async () => {
  for (const [uid, provider] of [[outsider, 'google.com'], [guest, 'anonymous'], [owner, 'anonymous']]) {
    await assertFails(setDoc(trip(login(uid, provider), 'new'), makeTrip(uid)))
  }
  const ref = trip(login(owner), 'new')
  await assertSucceeds(setDoc(ref, makeTrip()))
  await assertSucceeds(getDoc(ref))
})
test('creation validates fields, initial values, membership maps and timestamps', async () => {
  for (const change of [
    { ownerUid: outsider }, { name: 'x'.repeat(101) }, { timezone: '' }, { endDate: 1 },
    { startDate: '2026-13-11' }, { extra: true }, { memberUids: [owner, guest] },
    { memberAuth: { [owner]: 'code' } }, { memberNames: { [owner]: 'x', [guest]: 'y' } },
    { memberLastSeen: { [owner]: Timestamp.fromMillis(0) } }, { status: 'archived' },
    { createdAt: Timestamp.fromMillis(0) }, { offlineRegions: [1] }, { photosPurged: true },
    { lastJoinCode: code }, { archivedAt: Timestamp.now() },
  ]) await assertFails(setDoc(trip(login(owner), 'new'), { ...makeTrip(), ...change }))
})
test('reads and collection queries require membership, including all nested collections', async () => {
  await join()
  for (const db of [env.unauthenticatedContext().firestore(), login(outsider)]) {
    await assertFails(getDoc(trip(db)))
    await assertFails(getDocs(collection(db, 'trips')))
    for (const path of ['days', 'places', 'legs', 'legOptions', 'invites', 'places/p/photos']) {
      await assertFails(getDoc(doc(trip(db), path, 'item')))
      await assertFails(getDocs(collection(trip(db), path)))
    }
  }
  const db = login(guest, 'anonymous')
  await assertSucceeds(getDocs(query(collection(db, 'trips'), where('memberUids', 'array-contains', guest))))
  for (const path of ['days', 'places', 'legs', 'legOptions', 'invites', 'places/p/photos']) {
    await assertSucceeds(getDocs(collection(trip(db), path)))
  }
})
test('members can upload photos, edit other members’ caption and order, count, and delete', async () => {
  await seedPhotoPlace()
  await assertSucceeds(join())
  await assertSucceeds(setDoc(photo(login(owner)), makePhoto()))
  const db = login(guest, 'anonymous')
  await assertSucceeds(updateDoc(photo(db), { caption: '入口在側門', order: 4, updatedAt: serverTimestamp() }))
  assert.equal((await assertSucceeds(getCountFromServer(photos(db)))).data().count, 1)
  assert.equal((await getDoc(photo(db))).data().createdBy, owner)
  await assertSucceeds(deleteDoc(photo(db)))
  assert.equal((await getCountFromServer(photos(db))).data().count, 0)
})

test('nonmembers cannot read, count, or write photos and only the owner can delete archived photos', async () => {
  await join()
  await seedPhotoPlace()
  const ownerDb = login(owner)
  const outsiderDb = login(outsider)
  await assertSucceeds(setDoc(photo(ownerDb), makePhoto()))
  await assertFails(getDocs(photos(outsiderDb)))
  await assertFails(getCountFromServer(photos(outsiderDb)))
  await assertFails(setDoc(photo(outsiderDb, 'new'), makePhoto(outsider)))
  await assertFails(updateDoc(photo(outsiderDb), { caption: '新入口', updatedAt: serverTimestamp() }))
  await assertFails(deleteDoc(photo(outsiderDb)))
  await seed(db => updateDoc(trip(db), { status: 'archived' }))
  await assertSucceeds(getDoc(photo(ownerDb)))
  await assertFails(setDoc(photo(ownerDb, 'new'), makePhoto()))
  await assertFails(updateDoc(photo(ownerDb), { caption: '新入口', updatedAt: serverTimestamp() }))
  const guestDb = login(guest, 'anonymous')
  await assertSucceeds(getDoc(photo(guestDb)))
  await assertFails(setDoc(photo(guestDb, 'new'), makePhoto(guest)))
  await assertFails(updateDoc(photo(guestDb), { caption: '新入口', updatedAt: serverTimestamp() }))
  await assertFails(deleteDoc(photo(guestDb)))
  await assertSucceeds(deleteDoc(photo(ownerDb)))
})

test('only the owner can mark archived photos purged or finish an active restore', async () => {
  await join()
  const ref = trip(login(owner))
  const guestRef = trip(login(guest, 'anonymous'))
  const fields = photosPurged => ({ photosPurged, updatedAt: serverTimestamp() })
  await assertFails(updateDoc(ref, fields(true)))
  await assertSucceeds(updateDoc(ref, { status: 'archived', archivedAt: serverTimestamp(), updatedAt: serverTimestamp() }))
  await assertFails(updateDoc(guestRef, fields(true)))
  await assertFails(updateDoc(ref, { ...fields(true), name: '改名' }))
  await assertFails(updateDoc(ref, { ...fields(true), updatedAt: Timestamp.fromMillis(0) }))
  await assertSucceeds(updateDoc(ref, fields(true)))
  await assertFails(updateDoc(ref, fields(false)))
  await assertSucceeds(updateDoc(ref, { status: 'active', archivedAt: null, updatedAt: serverTimestamp() }))
  assert.equal((await getDoc(ref)).get('photosPurged'), true)
  await assertFails(updateDoc(guestRef, fields(false)))
  await assertFails(updateDoc(ref, { ...fields(false), name: '改名' }))
  await assertSucceeds(updateDoc(ref, fields(false)))
  assert.equal((await getDoc(ref)).get('photosPurged'), false)
})

test('photo Rules accept 900,000 bytes and reject 900,001 bytes', async () => {
  await seedPhotoPlace()
  const db = login(owner)
  const data = size => Bytes.fromUint8Array(new Uint8Array(size))
  await assertSucceeds(setDoc(photo(db), { ...makePhoto(), data: data(900_000), caption: '字'.repeat(500) }))
  await assertFails(setDoc(photo(db, 'large'), { ...makePhoto(), data: data(900_001) }))
})

test('photo Rules require the allowed shape, order, dimensions, writer and server timestamps', async () => {
  await seedPhotoPlace()
  const ref = photo(login(owner))
  const old = Timestamp.fromMillis(0)
  for (const invalid of [
    { extra: true }, { data: 'bytes' }, { order: 5 }, { order: -1 }, { order: 1.5 }, { order: '0' },
    { width: 0 }, { width: 2.5 }, { height: -1 }, { height: '960' },
    { caption: '字'.repeat(501) }, { caption: null }, { createdBy: guest }, { createdAt: old }, { updatedAt: old },
  ]) await assertFails(setDoc(ref, { ...makePhoto(), ...invalid }))
  const missingUpdatedAt = makePhoto()
  delete missingUpdatedAt.updatedAt
  await assertFails(setDoc(ref, missingUpdatedAt))
})

test('photo edits cannot change upload fields and require a new server timestamp', async () => {
  await seedPhotoPlace()
  const ref = photo(login(owner))
  await assertSucceeds(setDoc(ref, makePhoto()))
  for (const invalid of [
    { data: Bytes.fromUint8Array(Uint8Array.of(1)) }, { width: 64 }, { height: 64 },
    { createdAt: serverTimestamp() }, { createdBy: guest }, { caption: '字'.repeat(501) }, { order: 5 },
    { updatedAt: Timestamp.fromMillis(0) },
  ]) await assertFails(updateDoc(ref, { updatedAt: serverTimestamp(), ...invalid }))
  await assertFails(updateDoc(ref, { caption: '新入口' }))
})

test('photo reconciliation reuses cached bytes, receives changed photos, and clears deleted photos from cache', async () => {
  await seedPhotoPlace()
  await assertSucceeds(join())
  const source = login(owner)
  const target = login(guest, 'anonymous')
  const ref = photos(target)
  const sync = async expected => {
    let received = 0
    const result = await synchronizePhotos(ref, { online: true, received: count => { received += count } })
    assert.equal(received, expected)
    return result
  }
  await setDoc(photo(source, 'a'), makePhoto())
  await setDoc(photo(source, 'b'), makePhoto())
  assert.equal((await sync(2)).ids.length, 2)
  assert.equal((await sync(0)).ids.length, 2)
  await updateDoc(photo(source, 'a'), { caption: '入口在側門', updatedAt: serverTimestamp() })
  assert.equal((await sync(1)).ids.length, 2)
  assert.equal((await getDocsFromCache(ref)).docs.find(doc => doc.id === 'a').get('caption'), '入口在側門')
  const batch = writeBatch(source)
  batch.delete(photo(source, 'b')).set(photo(source, 'c'), makePhoto())
  await batch.commit()
  assert.deepEqual((await sync(3)).ids.sort(), ['a', 'c'])
  assert.deepEqual((await getDocsFromCache(ref)).docs.map(doc => doc.id).sort(), ['a', 'c'])
  assert.equal((await sync(0)).ids.length, 2)
})

test('place deletion clears photos and both route directions even when another member adds a photo during the read', async () => {
  await assertSucceeds(join())
  await seedPhotoPlace()
  const db = login(owner)
  const member = login(guest, 'anonymous')
  await assertSucceeds(setDoc(photo(db), makePhoto()))
  await seed(async admin => {
    const ref = trip(admin)
    const batch = writeBatch(admin)
    batch.set(doc(ref, 'places/b'), makePlace())
    batch.set(doc(ref, 'legs/p_b'), { ...makeLeg(), fromPlaceId: 'p' })
    batch.set(doc(ref, 'legs/b_p'), { ...makeLeg(), fromPlaceId: 'b', toPlaceId: 'p' })
    batch.set(doc(ref, 'legOptions/forward'), { ...makeOption(), legId: 'p_b' })
    batch.set(doc(ref, 'legOptions/reverse'), { ...makeOption(), legId: 'b_p' })
    await batch.commit()
  })
  let added = false
  await deletePlaceCascade(trip(db), 'p', getDocsFromServer, async () => {
    const result = await readPhotosForDeletion(photos(db))
    if (!added) {
      added = true
      const batch = writeBatch(member)
      batch.set(photo(member, 'during-delete'), makePhoto(guest))
      batch.update(trip(member), { updatedAt: serverTimestamp() })
      await batch.commit()
    }
    return result
  })
  await assertFails(setDoc(photo(member, 'after-delete'), makePhoto(guest)))
  await seed(async admin => {
    const ref = trip(admin)
    assert.equal((await getDoc(doc(ref, 'places/p'))).exists(), false)
    assert.equal((await getDoc(doc(ref, 'places/b'))).exists(), true)
    for (const path of ['places/p/photos', 'legs', 'legOptions']) {
      assert.equal((await getDocs(collection(ref, path))).size, 0, path)
    }
  })
})

test('trip deletion is owner-only, retains parents on failure, and retries from remaining documents', async () => {
  await assertSucceeds(join())
  await seed(async admin => {
    const ref = trip(admin)
    const batch = writeBatch(admin)
    for (let i = 0; i < 101; i++) batch.set(doc(ref, 'days', `day-${i}`), makeDay())
    batch.set(invite(admin, otherCode), makeInvite())
    batch.set(doc(ref, 'places/p'), makePlace())
    batch.set(photo(admin), makePhoto())
    batch.set(doc(ref, 'legs/a_b'), makeLeg())
    batch.set(doc(ref, 'legOptions/option'), makeOption())
    await batch.commit()
  })
  await assert.rejects(deleteTripCascade(trip(login(guest)), guest, () => {}), /擁有者/)
  const db = login(owner)
  const ref = trip(db)
  await assertSucceeds(updateDoc(ref, { status: 'archived', archivedAt: serverTimestamp(), updatedAt: serverTimestamp() }))
  await assert.rejects(deleteTripCascade(ref, owner, () => {}), /未封存/)
  await assertSucceeds(updateDoc(ref, { status: 'active', archivedAt: null, updatedAt: serverTimestamp() }))
  const counts = []
  await assert.rejects(deleteTripCascade(ref, owner, count => counts.push(count), (target, path) => {
    if (path.endsWith('/photos')) return Promise.reject(new Error('simulated connection failure'))
    return getDocsFromServer(target)
  }), /connection failure/)
  assert.ok(counts.length >= 5)
  assert.equal((await getDoc(ref)).exists(), true)
  assert.equal((await getDoc(ref)).get('status'), 'active')
  assert.equal((await getDocsFromServer(collection(ref, 'days'))).size, 0)
  assert.equal((await getDoc(doc(ref, 'places/p'))).exists(), true)
  assert.equal((await getCountFromServer(photos(db))).data().count, 1)
  const resumed = []
  await deleteTripCascade(ref, owner, count => resumed.push(count))
  assert.deepEqual(resumed, [2])
  await seed(async admin => {
    const deleted = trip(admin)
    assert.equal((await getDoc(deleted)).exists(), false)
    for (const path of ['invites', 'days', 'legs', 'legOptions', 'places', 'places/p/photos']) {
      assert.equal((await getDocs(collection(deleted, path))).size, 0, path)
    }
  })
})

test('members can edit trip details and active subcollections', async () => {
  await join()
  const db = login(guest, 'anonymous')
  await assertSucceeds(updateDoc(trip(db), { name: '霧港', startDate: '2027-02-03', endDate: '2027-02-04', timezone: 'UTC', updatedAt: serverTimestamp() }))
  for (const field of ['status', 'archivedAt', 'photosPurged', 'offlineRegions', 'ownerUid', 'createdAt']) {
    await assertFails(updateDoc(trip(login(owner)), { [field]: 'changed' }))
  }
  await assertFails(setDoc(doc(trip(db), 'places/p/photos/photo'), { order: 0 }))
  for (const [path, fields, patch] of [
    ['days/d', makeDay(), { order: 1 }],
    ['places/p', makePlace(guest), { order: 1, updatedAt: serverTimestamp() }],
    ['legs/a_b', makeLeg(guest), { primaryOptionId: 'second', updatedAt: serverTimestamp() }],
    ['legOptions/first', makeOption(guest), { note: '月港', updatedAt: serverTimestamp() }],
  ]) {
    const ref = doc(trip(db), path)
    await assertSucceeds(setDoc(ref, fields))
    await assertSucceeds(getDoc(ref))
    await assertSucceeds(updateDoc(ref, patch))
    await assertSucceeds(deleteDoc(ref))
  }
  await issue(otherCode)
  await seed(db => updateDoc(trip(db), { status: 'archived' }))
  for (const path of ['days/d', 'places/p', 'legs/l', 'places/p/photos/photo']) {
    await assertFails(setDoc(doc(trip(login(owner)), path), { order: 1 }))
  }
  await assertFails(deleteDoc(invite(login(owner), otherCode)))
  await assertFails(setDoc(invite(login(owner), thirdCode), makeInvite()))
  await assertFails(join(outsider, otherCode))
})
test('only the owner may archive or unarchive a trip with the required timestamps', async () => {
  await join()
  const ref = trip(login(owner))
  const memberRef = trip(login(guest))
  const archive = { status: 'archived', archivedAt: serverTimestamp(), updatedAt: serverTimestamp() }
  const unarchive = { status: 'active', archivedAt: null, updatedAt: serverTimestamp() }
  await assertFails(updateDoc(memberRef, archive))
  await assertFails(updateDoc(ref, { ...archive, name: '改名' }))
  await assertFails(updateDoc(ref, { ...archive, photosPurged: true }))
  await assertFails(updateDoc(ref, { ...archive, archivedAt: Timestamp.fromMillis(0) }))
  await assertFails(updateDoc(ref, { ...archive, updatedAt: Timestamp.fromMillis(0) }))
  await assertSucceeds(updateDoc(ref, archive))
  const archived = (await getDoc(memberRef)).data()
  assert.equal(archived.status, 'archived')
  assert(archived.archivedAt.isEqual(archived.updatedAt))
  await assertFails(updateDoc(ref, archive))
  await assertFails(deleteDoc(ref))
  await assertFails(updateDoc(memberRef, { ['memberLastSeen.' + guest]: serverTimestamp() }))
  await assertFails(updateDoc(memberRef, { ['memberAuth.' + guest]: 'google' }))
  await assertFails(updateDoc(memberRef, unarchive))
  await assertFails(updateDoc(ref, { ...unarchive, archivedAt: serverTimestamp() }))
  await assertFails(updateDoc(ref, { ...unarchive, name: '改名' }))
  await assertSucceeds(updateDoc(ref, unarchive))
  assert.equal((await getDoc(memberRef)).get('archivedAt'), null)
  await assertSucceeds(updateDoc(memberRef, { ['memberAuth.' + guest]: 'google' }))
})

test('only the active owner may change up to ten offline regions with a server timestamp', async () => {
  await join()
  await issue(otherCode)
  await join('second-guest', otherCode, 'google')
  const ref = trip(login(owner))
  const fields = offlineRegions => ({ offlineRegions, updatedAt: serverTimestamp() })
  const ten = Array.from({ length: 10 }, (_, i) => ({ name: '地區' + i }))
  for (const list of [ten, ten.slice(1), []]) await assertSucceeds(updateDoc(ref, fields(list)))
  for (const db of [login(guest, 'anonymous'), login('second-guest'), login(outsider)]) {
    await assertFails(updateDoc(trip(db), fields(ten)))
  }
  for (const change of [fields([...ten, {}]), fields('wrong'), { ...fields(ten), name: '新名稱' },
    { ...fields(ten), status: 'archived' }, { ...fields(ten), updatedAt: Timestamp.fromMillis(0) },
    { offlineRegions: ten }]) await assertFails(updateDoc(ref, change))
  await seed(db => updateDoc(trip(db), { status: 'archived' }))
  await assertFails(updateDoc(ref, fields(ten)))
})

test('only the active trip owner can issue and revoke exact seven-day invites', async () => {
  await join()
  const db = login(owner)
  await assertSucceeds(setDoc(invite(db, otherCode), makeInvite()))
  await assertFails(updateDoc(invite(db, otherCode), { createdAt: Timestamp.now() }))
  await assertFails(deleteDoc(invite(login(guest), otherCode)))
  await assertSucceeds(deleteDoc(invite(db, otherCode)))
  await assertFails(setDoc(invite(login(guest), otherCode), { ...makeInvite(), createdBy: guest }))
  await assertFails(setDoc(invite(db, 'short'), makeInvite()))
  for (const bad of [
    { createdBy: outsider }, { extra: true }, { createdAt: Timestamp.fromMillis(0) },
    { expiresAt: Timestamp.fromMillis(Date.now() + week - 30000) },
    { expiresAt: Timestamp.fromMillis(Date.now() + week + 30000) }, makeInvite(Date.now() + 6 * 60000),
  ]) await assertFails(setDoc(invite(db, otherCode), { ...makeInvite(), ...bad }))
  await assertSucceeds(setDoc(invite(db, otherCode), makeInvite(Date.now() + 60000)))
})
test('valid anonymous and Google joins preserve others and count concurrent arrivals', async () => {
  await assertSucceeds(join())
  await Promise.all([issue(otherCode), issue(thirdCode)])
  const results = await Promise.allSettled([join(outsider, otherCode, 'google'), join('fictional-fourth', thirdCode, 'google')])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'permission-denied')
  const data = (await getDoc(trip(login(guest)))).data()
  assert.equal(data.memberUids.length, 3)
  assert.equal(data.memberAuth[data.memberUids[2]], 'google')
  assert.ok(data.memberLastSeen[guest] instanceof Timestamp)
  assert.equal((await getDocs(collection(trip(login(owner)), 'invites'))).size, 1)
})
test('nonexistent, foreign, expired and revoked invites cannot admit a member', async () => {
  await assertFails(join(guest, otherCode))
  await seed(db => setDoc(trip(db, 'other-trip'), makeTrip()))
  await assertFails(commitJoin(trip(login(guest, 'anonymous'), 'other-trip'), joining(guest), code))
  await seed(db => setDoc(invite(db), makeInvite(Date.now() - week - 1000)))
  await assertFails(join())
  await assertSucceeds(deleteDoc(invite(login(owner))))
  await assertFails(join())
})
test('joining changes only the caller’s matching membership, name and server time', async () => {
  const valid = joining(guest)
  for (const change of [
    { name: '改名' }, { extra: true }, { ownerUid: guest }, { status: 'archived' },
    { ['memberNames.' + owner]: '改名' }, { ['memberAuth.' + owner]: 'code' },
    { ['memberLastSeen.' + owner]: serverTimestamp() }, { ['memberLastSeen.' + guest]: Timestamp.now() },
    { memberUids: [owner, outsider] }, { memberUids: [owner, guest, outsider] },
    { memberUids: [owner, guest, guest] }, { ['memberNames.' + guest]: '' }, { ['memberAuth.' + guest]: 'google' },
  ]) await assertFails(commitJoin(trip(login(guest, 'anonymous')), { ...valid, ...change }, code))
  await join()
  await assertFails(updateDoc(trip(login(guest)), new FieldPath('memberNames', guest), '改名', 'lastJoinCode', otherCode))
})
test('only Google-authenticated members can upgrade their own code entry alone', async () => {
  await join()
  const field = 'memberAuth.' + guest
  await assertFails(updateDoc(trip(login(guest, 'anonymous')), { [field]: 'google' }))
  await assertFails(updateDoc(trip(login(owner)), { [field]: 'google' }))
  await assertFails(updateDoc(trip(login(guest)), { [field]: 'google', name: '改名' }))
  await assertSucceeds(updateDoc(trip(login(guest)), { [field]: 'google' }))
  await assertFails(updateDoc(trip(login(guest)), { [field]: 'code' }))
})
test('last seen writes require own server timestamp and no other changes', async () => {
  await join()
  const ref = trip(login(guest))
  await assertSucceeds(updateDoc(ref, new FieldPath('memberLastSeen', guest), serverTimestamp()))
  await assertFails(updateDoc(ref, new FieldPath('memberLastSeen', owner), serverTimestamp()))
  for (const offset of [-60000, 60000]) await assertFails(updateDoc(ref, new FieldPath('memberLastSeen', guest), Timestamp.fromMillis(Date.now() + offset)))
  await assertFails(updateDoc(ref, new FieldPath('memberLastSeen', guest), serverTimestamp(), 'updatedAt', serverTimestamp()))
})
test('members can update only their own valid profile on active trips, including legacy trips without avatars', async () => {
  await join()
  const ref = trip(login(guest, 'anonymous'))
  const name = 'memberNames.' + guest
  const avatar = 'memberAvatars.' + guest
  assert.equal((await getDoc(ref)).data().memberAvatars, undefined)
  await assertSucceeds(updateDoc(ref, { [name]: '新名字' }))
  await seed(db => updateDoc(trip(db), { [avatar]: 'p03-c2' }))
  await assertSucceeds(updateDoc(ref, { [name]: '舊代號旅人' }))
  assert.equal((await getDoc(ref)).get(avatar), 'p03-c2')
  await assertSucceeds(updateDoc(ref, { [avatar]: 'p13' }))
  await assertSucceeds(updateDoc(ref, { [avatar]: 'p02' }))
  await assertSucceeds(updateDoc(ref, { [name]: '星旅人', [avatar]: 'p07' }))
  for (const fields of [
    { ['memberNames.' + owner]: '其他' }, { ['memberAvatars.' + owner]: 'p04' },
    { [name]: '' }, { [name]: '旅'.repeat(61) }, { [avatar]: 'p03-c2' }, { [avatar]: 'p100' }, { [avatar]: 'p1' },
    { [avatar]: deleteField() }, { memberAvatars: ['p01'] }, { [name]: '同行', name: '別的行程' },
  ]) await assertFails(updateDoc(ref, fields))
  await seed(db => updateDoc(trip(db), { status: 'archived', archivedAt: serverTimestamp() }))
  await assertFails(updateDoc(ref, { [avatar]: 'p03' }))
})

test('trip creation and invitation join carry only the caller’s avatar, and removal must clear it', async () => {
  const ownerDb = login(owner)
  await assertSucceeds(setDoc(trip(ownerDb, 'other'), { ...makeTrip(), memberAvatars: { [owner]: 'p01' } }))
  await assertFails(setDoc(trip(ownerDb, 'legacy-avatar'), { ...makeTrip(), memberAvatars: { [owner]: 'p01-c2' } }))
  await assertFails(setDoc(trip(ownerDb, 'foreign-avatar'), { ...makeTrip(), memberAvatars: { [guest]: 'p01' } }))
  const guestRef = trip(login(guest, 'anonymous'))
  const own = 'memberAvatars.' + guest
  await assertFails(commitJoin(guestRef, { ...joining(guest), ['memberAvatars.' + owner]: 'p02' }, code))
  await assertFails(commitJoin(guestRef, { ...joining(guest), [own]: 'invalid' }, code))
  await assertSucceeds(commitJoin(guestRef, { ...joining(guest), [own]: 'p09' }, code))
  assert.equal((await getDoc(guestRef)).data().memberAvatars[guest], 'p09')
  const ref = trip(ownerDb)
  await assertFails(updateDoc(ref, remove(guest)))
  await assertSucceeds(updateDoc(ref, { ...remove(guest), [own]: deleteField() }))
  assert.deepEqual((await getDoc(ref)).data().memberAvatars, {})
})

test('owner removes all and only the departing membership fields and can delete the trip', async () => {
  await join()
  await issue(otherCode)
  await join(outsider, otherCode)
  const ref = trip(login(owner))
  await assertFails(updateDoc(trip(login(guest)), remove(outsider)))
  await assertFails(updateDoc(ref, remove(owner)))
  await assertFails(updateDoc(ref, { memberUids: arrayRemove(guest) }))
  await assertFails(updateDoc(ref, { ...remove(guest), ['memberNames.' + outsider]: '改名' }))
  await assertSucceeds(updateDoc(ref, remove(guest)))
  await assertFails(getDoc(trip(login(guest))))
  await assertFails(deleteDoc(trip(login(outsider))))
  await issue(thirdCode)
  const batch = writeBatch(ref.firestore)
  batch.delete(invite(ref.firestore, thirdCode)).delete(ref)
  await assertSucceeds(batch.commit())
})

test('membership and consumption of the matching invitation must commit together', async () => {
  const db = login(guest, 'anonymous')
  await issue(otherCode)
  await assertFails(updateDoc(trip(db), joining(guest)))
  await assertFails(deleteDoc(invite(db)))
  const batch = writeBatch(db)
  batch.update(trip(db), joining(guest)).delete(invite(db)).delete(invite(db, otherCode))
  await assertFails(batch.commit())
  await assertFails(commitJoin(trip(db), joining(guest), otherCode))
  const ownerDb = login(owner)
  assert.equal((await getDocs(collection(trip(ownerDb), 'invites'))).size, 2)
  assert.deepEqual((await getDoc(trip(ownerDb))).data().memberUids, [owner])
  await assertSucceeds(join())
  assert.ok((await getDoc(invite(ownerDb, otherCode))).exists())
})

test('used invites cannot admit another person or readmit a removed member', async () => {
  await join()
  await assertFails(join(outsider))
  const { lastJoinCode, ...withoutCode } = joining(outsider)
  await assertFails(updateDoc(trip(login(outsider, 'anonymous')), withoutCode))
  await assertSucceeds(updateDoc(trip(login(owner)), remove(guest)))
  await assertFails(join(guest))
  assert.deepEqual((await getDoc(trip(login(owner)))).data().memberUids, [owner])
})

test('two people presenting one invitation concurrently admit exactly one member', async () => {
  const results = await Promise.allSettled([join(guest), join(outsider)])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'permission-denied')
  const db = login(owner)
  const winner = results[0].status === 'fulfilled' ? guest : outsider
  assert.deepEqual((await getDoc(trip(db))).data().memberUids, [owner, winner])
  assert.equal((await getDoc(invite(db))).exists(), false)
})

test('day writes require the four specified fields and a calendar date or null', async () => {
  const ref = doc(trip(login(owner)), 'days/d')
  await assertSucceeds(setDoc(ref, makeDay()))
  await assertSucceeds(updateDoc(ref, { date: '2028-02-29', title: '月'.repeat(100) }))
  for (const patch of [{ date: '2027-02-29' }, { date: '2027-00-04' }, { date: 0 },
    { title: '月'.repeat(101) }, { title: null }, { color: 'orange' }, { color: '#fff' },
    { order: '1' }, { extra: true }, { date: deleteField() }]) {
    await assertFails(updateDoc(ref, patch))
  }
})

test('place fields enforce coordinates, categories, text limits, time, attribution and schema', async () => {
  const ref = doc(trip(login(owner)), 'places/p')
  const valid = makePlace()
  await assertSucceeds(setDoc(ref, valid))
  for (const category of ['sight', 'food', 'cafe', 'shop', 'lodging', 'station', 'other']) {
    await assertSucceeds(updateDoc(ref, { category, updatedAt: serverTimestamp() }))
  }
  await assertSucceeds(updateDoc(ref, { lat: -90, lng: 180, plannedTime: '23:59', stayMinutes: 45,
    dayId: 'fictional-day', updatedAt: serverTimestamp() }))
  for (const patch of [
    { name: '' }, { name: 'a'.repeat(201) }, { lat: 90.01 }, { lat: -91 }, { lat: '0' },
    { lng: 181 }, { lng: -180.01 }, { category: 'unknown' }, { dayId: 4 }, { order: null },
    { plannedTime: '24:01' }, { plannedTime: 3 }, { stayMinutes: -1 }, { stayMinutes: '30' },
    { hours: 'a'.repeat(1001) }, { price: 'a'.repeat(501) }, { note: 'a'.repeat(5001) },
    { checkInDate: '2027-04-01' }, { checkOutDate: '2027-04-02' }, { extra: true },
    { updatedAt: Timestamp.fromMillis(0) }, { updatedBy: guest }, { links: deleteField() },
  ]) await assertFails(updateDoc(ref, { updatedAt: serverTimestamp(), ...patch }))
  await assertFails(updateDoc(ref, { name: '新名稱' }))
})

test('lodging can be unscheduled or use ordered stay dates, independent of days', async () => {
  const ref = doc(trip(login(owner)), 'places/p')
  const lodging = { ...makePlace(), category: 'lodging' }
  await assertSucceeds(setDoc(ref, lodging))
  await assertSucceeds(setDoc(ref, { ...lodging, checkInDate: '2028-02-29', checkOutDate: '2028-03-02' }))
  for (const change of [{ dayId: 'fictional-day' }, { checkInDate: '2027-02-29' },
    { checkOutDate: 1 }, { checkInDate: '2028-03-03', checkOutDate: '2028-03-02' }]) {
    await assertFails(setDoc(ref, { ...lodging, ...change }))
  }
})

test('validates all twenty links, including their fields and URLs', async () => {
  const ref = doc(trip(login(owner)), 'places/p')
  const links = Array.from({ length: 20 }, (_, i) => ({ label: '參考', url: (i % 2 ? 'https' : 'http') + '://fixture.example/' + i }))
  await assertSucceeds(setDoc(ref, { ...makePlace(), links }))
  for (const bad of [links.concat(links[0]), {}, ['url'], [{ url: 'https://fixture.example' }],
    [{ ...links[0], extra: 3 }], [{ ...links[0], label: 'a'.repeat(101) }],
    [{ ...links[0], url: 'https://fixture.example/' + 'a'.repeat(2048) }]]) {
    await assertFails(setDoc(ref, { ...makePlace(), links: bad }))
  }
  for (let i = 0; i < links.length; i++) {
    await assertFails(setDoc(ref, { ...makePlace(), links: links.with(i, { label: '參考', url: 'ftp://fixture.example/' }) }))
  }
})

test('nonmembers and members of archived trips cannot write valid day or place documents', async () => {
  for (const [path, fields] of [['days/d', makeDay()], ['places/p', makePlace(outsider)]]) {
    await assertFails(setDoc(doc(trip(login(outsider)), path), fields))
  }
  const db = login(owner)
  await assertSucceeds(setDoc(doc(trip(db), 'days/d'), makeDay()))
  await assertSucceeds(setDoc(doc(trip(db), 'places/p'), makePlace()))
  await seed(db => updateDoc(trip(db), { status: 'archived' }))
  for (const [path, fields] of [['days/d', makeDay()], ['places/p', makePlace()]]) {
    await assertFails(setDoc(doc(trip(db), path + '2'), fields))
    await assertFails(updateDoc(doc(trip(db), path), fields))
    await assertFails(deleteDoc(doc(trip(db), path)))
  }
})

test('route writes require active membership, archived routes remain readable to members', async () => {
  for (const [path, make] of [['legs/a_b', makeLeg], ['legOptions/first', makeOption]]) {
    const ref = doc(trip(login(outsider)), path)
    await assertFails(setDoc(ref, make(outsider)))
    await assertSucceeds(setDoc(doc(trip(login(owner)), path), make()))
    await assertFails(updateDoc(ref, { updatedBy: outsider, updatedAt: serverTimestamp() }))
    await assertFails(deleteDoc(ref))
  }
  const db = login(owner)
  await seed(db => updateDoc(trip(db), { status: 'archived' }))
  for (const path of ['legs/a_b', 'legOptions/first']) {
    const ref = doc(trip(db), path)
    await assertSucceeds(getDoc(ref))
    await assertFails(updateDoc(ref, { updatedAt: serverTimestamp() }))
    await assertFails(deleteDoc(ref))
  }
  await assertFails(setDoc(doc(trip(db), 'legs/b_a'), { ...makeLeg(), fromPlaceId: 'b', toPlaceId: 'a' }))
  await assertFails(setDoc(doc(trip(db), 'legOptions/second'), makeOption()))
})

test('legs enforce endpoint identity, draft fields and write attribution', async () => {
  const db = login(owner)
  const ref = doc(trip(db), 'legs/a_b')
  const walk = { draftKind: 'walk', draftPolyline: '?'.repeat(20000), draftDurationMin: 0, draftDistanceM: 1.5 }
  for (const change of [{}, { draftKind: 'straight', primaryOptionId: null },
    { ...walk, draftFetchedAt: Timestamp.now(), primaryOptionId: 'first' }]) {
    await assertSucceeds(setDoc(ref, { ...makeLeg(), ...change }))
  }
  await assertSucceeds(setDoc(ref, makeLeg(), { merge: true }))
  assert.equal((await getDoc(ref)).data().primaryOptionId, 'first')
  for (const [id, from, to] of [['b_a', 'a', 'b'], ['a_a', 'a', 'a'], ['1_b', 1, 'b'], ['_b', '', 'b']]) {
    await assertFails(setDoc(doc(trip(db), 'legs/' + id), { ...makeLeg(), fromPlaceId: from, toPlaceId: to }))
  }
  for (const change of [
    { dayId: null }, { draftKind: 'train' }, { draftKind: 'walk' }, { ...walk, draftPolyline: '' },
    { ...walk, draftPolyline: '?'.repeat(20001) }, { ...walk, draftPolyline: ['?'] },
    { ...walk, draftDistanceM: -1 }, { ...walk, draftDurationMin: '1' }, { draftDurationMin: 0 },
    { draftDistanceM: 0 }, { draftKind: 'straight', draftPolyline: '?' }, { primaryOptionId: 2 },
    { draftFetchedAt: '' }, { updatedAt: Timestamp.fromMillis(0) }, { updatedBy: guest },
  ]) await assertFails(setDoc(ref, { ...makeLeg(), ...change }))
  await assertFails(updateDoc(ref, { draftFetchedAt: deleteField(), updatedAt: serverTimestamp() }))
})

test('options enforce the schema, creation time, attribution and PR 4b field limits', async () => {
  const ref = doc(trip(login(owner)), 'legOptions/first')
  await assertFails(setDoc(ref, { ...makeOption(), createdAt: Timestamp.fromMillis(0) }))
  await assertSucceeds(setDoc(ref, makeOption()))
  const createdAt = (await getDoc(ref)).data().createdAt
  for (const [kind, manualMode, timeSource] of [
    ['manual', 'walk', 'manual'], ['manual', 'transit', 'google'], ['manual', 'taxi', 'manual'],
    ['manual', 'other', 'manual'], ['transit', null, 'transitous'],
  ]) await assertSucceeds(updateDoc(ref, { kind, manualMode, timeSource, updatedAt: serverTimestamp() }))
  const url = 'https://fixture.example/'
  await assertSucceeds(updateDoc(ref, {
    durationMin: 12.5, distanceM: 0, queryBasis: 'weekdayDaytime', queryDate: '2028-02-29',
    departuresInWindow: 1, fetchedAt: Timestamp.now(), fare: '月'.repeat(200), note: '月'.repeat(5000),
    googleMapsUrl: url.padEnd(2048, 'a'), lastDeparture: '23:59', lastDepartureDate: '2028-03-01',
    routeEdited: true, updatedAt: serverTimestamp(),
  }))
  await assertSucceeds(updateDoc(ref, { queryBasis: 'now', googleMapsUrl: 'http://fixture.example/', updatedAt: serverTimestamp() }))
  for (const change of [
    { dayId: null }, { legId: null }, { kind: 'car' }, { manualMode: 'taxi' }, { kind: 'manual', manualMode: 'car' },
    { timeSource: 'unknown' }, { routeEdited: 0 }, { queryBasis: 'weekday' }, { queryDate: '2027-02-29' },
    { durationMin: -1 }, { distanceM: '1' }, { departuresInWindow: -1 }, { fetchedAt: 'now' },
    { lastDeparture: '24:00' }, { lastDeparture: 1234 }, { lastDepartureDate: '2027/03/01' },
    { fare: '月'.repeat(201) }, { googleMapsUrl: 'ftp://fixture.example/' }, { googleMapsUrl: 'https://' },
    { googleMapsUrl: url.padEnd(2049, 'a') }, { note: '月'.repeat(5001) }, { fare: deleteField() },
    { createdAt: serverTimestamp() }, { createdAt: deleteField() }, { updatedAt: Timestamp.fromMillis(0) }, { updatedBy: guest },
  ]) await assertFails(updateDoc(ref, { updatedAt: serverTimestamp(), ...change }))
  assert.ok((await getDoc(ref)).data().createdAt.isEqual(createdAt))
})

test('members can save sixteen fully populated segments and edit the option note', async () => {
  const ref = doc(trip(login(owner)), 'legOptions/full')
  const segment = {
    mode: 'train', line: '月'.repeat(50), headsign: '月'.repeat(200), fromName: '月'.repeat(200),
    toName: '月'.repeat(200), platform: '月'.repeat(20), stops: 2, durationMin: 3.5, distanceM: 100,
    polyline: '?'.repeat(20000),
  }
  const modes = ['walk', 'train', 'metro', 'tram', 'bus', 'other']
  const segments = Array.from({ length: 16 }, (_, i) => ({ ...segment, mode: modes[i % modes.length] }))
  await assertSucceeds(setDoc(ref, { ...makeOption(), kind: 'transit', segments, durationMin: 10,
    distanceM: 100, queryDate: '2028-02-29', lastDepartureDate: '2028-03-02', lastDeparture: '23:59',
    googleMapsUrl: 'https://fixture.example/', fetchedAt: Timestamp.now(), departuresInWindow: 2 }))
  const note = '旅伴補上備註'
  await assertSucceeds(updateDoc(ref, { note, updatedAt: serverTimestamp() }))
  const saved = (await getDoc(ref)).data()
  assert.equal(saved.note, note)
  assert.deepEqual(saved.segments, segments)
})

test('a trip member can save PR 4b manual routes and edit individual option fields', async () => {
  await seed(db => setDoc(trip(db), {
    ...makeTrip(), memberUids: [owner, guest], memberNames: { [owner]: '北辰', [guest]: '南星' },
    memberAuth: { [owner]: 'google', [guest]: 'google' },
  }))
  const tripRef = trip(login(guest))
  const manual = doc(tripRef, 'legOptions/manual')
  const walk = doc(tripRef, 'legOptions/walk')
  const transit = doc(tripRef, 'legOptions/transit')
  const stamp = () => ({ updatedAt: serverTimestamp(), updatedBy: guest })
  await assertSucceeds(setDoc(manual, {
    ...makeOption(guest), kind: 'manual', manualMode: 'transit', timeSource: 'manual', durationMin: 18, distanceM: 1200,
    segments: [{ ...makeSegment(), mode: 'other', toName: '星港' }, { ...makeSegment(), mode: 'other', fromName: '星港' }],
  }))
  await assertSucceeds(setDoc(walk, { ...makeOption(guest), durationMin: 5, distanceM: 350 }))
  await assertSucceeds(updateDoc(walk, { segments: [makeSegment()], distanceM: 490, routeEdited: true, ...stamp() }))
  assert.equal((await getDoc(walk)).data().durationMin, 5)
  await assertSucceeds(setDoc(transit, { ...makeOption(guest), kind: 'transit', note: '試乘備註' }))
  await assertSucceeds(updateDoc(transit, { fare: '€3', googleMapsUrl: 'https://fixture.example/route', ...stamp() }))
  await assertSucceeds(updateDoc(transit, { durationMin: 15, distanceM: 1600, timeSource: 'google', ...stamp() }))
  await assertSucceeds(updateDoc(transit, { durationMin: 17, timeSource: 'manual', ...stamp() }))
  await assertSucceeds(updateDoc(transit, {
    segments: [makeSegment()], durationMin: 13, distanceM: 1450, timeSource: 'transitous', ...stamp(),
  }))
  await assertSucceeds(updateDoc(transit, { lastDeparture: '22:47', lastDepartureDate: '2026-12-03', ...stamp() }))
  const saved = (await getDoc(transit)).data()
  assert.deepEqual([saved.fare, saved.note, saved.googleMapsUrl, saved.timeSource, saved.lastDeparture, saved.lastDepartureDate],
    ['€3', '試乘備註', 'https://fixture.example/route', 'transitous', '22:47', '2026-12-03'])
})

test('option rules require a list of one to sixteen items and leave item validation to the app', async () => {
  const ref = doc(trip(login(owner)), 'legOptions/size')
  for (const segments of [[], Array(17).fill(makeSegment()), null, 'walk', { mode: 'walk' }]) {
    await assertFails(setDoc(ref, { ...makeOption(), segments }))
  }
  await assertSucceeds(setDoc(ref, { ...makeOption(), segments: [{ mode: 'unknown' }] }))
  await assertFails(updateDoc(ref, { segments: [], updatedAt: serverTimestamp() }))
  await assertFails(updateDoc(ref, { segments: Array(17).fill(makeSegment()), updatedAt: serverTimestamp() }))
})
