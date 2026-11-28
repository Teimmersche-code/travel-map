import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, beforeEach, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import {
  arrayRemove, arrayUnion, collection, deleteDoc, deleteField, doc, FieldPath, getDoc, getDocs,
  query, serverTimestamp, setDoc, setLogLevel, Timestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore'

const rules = await readFile(new URL('../../firestore.rules', import.meta.url), 'utf8')
const [owner] = JSON.parse(rules.match(/function tripCreators\(\)\s*\{\s*return (\[[^\]]+\])/)[1])
const guest = 'fictional-guest'
const outsider = 'fictional-outsider'
const code = 'AAAAAAAAAAAAAAAAAAAAAQ'
const otherCode = 'BBBBBBBBBBBBBBBBBBBBBA'
const week = 7 * 86400000
let env
const login = (uid, provider = 'google.com') => env.authenticatedContext(uid, {
  firebase: { sign_in_provider: provider, identities: {} },
}).firestore()
const trip = (db, id = 'fictional-trip') => doc(db, 'trips', id)
const invite = (db, token = code) => doc(trip(db), 'invites', token)
const seed = operation => env.withSecurityRulesDisabled(ctx => operation(ctx.firestore()))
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
const join = (uid = guest) => updateDoc(trip(login(uid, 'anonymous')), joining(uid))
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
    for (const path of ['days', 'places', 'legs', 'invites', 'places/p/photos']) {
      await assertFails(getDoc(doc(trip(db), path, 'item')))
      await assertFails(getDocs(collection(trip(db), path)))
    }
  }
  const db = login(guest, 'anonymous')
  await assertSucceeds(getDocs(query(collection(db, 'trips'), where('memberUids', 'array-contains', guest))))
  for (const path of ['days', 'places', 'legs', 'invites', 'places/p/photos']) {
    await assertSucceeds(getDocs(collection(trip(db), path)))
  }
})
test('members can edit trip details and active subcollections, photos remain read-only', async () => {
  await join()
  const db = login(guest, 'anonymous')
  await assertSucceeds(updateDoc(trip(db), { name: '霧港', startDate: '2027-02-03', endDate: '2027-02-04', timezone: 'UTC', updatedAt: serverTimestamp() }))
  for (const field of ['status', 'archivedAt', 'photosPurged', 'offlineRegions', 'ownerUid', 'createdAt']) {
    await assertFails(updateDoc(trip(login(owner)), { [field]: 'changed' }))
  }
  await assertFails(setDoc(doc(trip(db), 'places/p/photos/photo'), { order: 0 }))
  for (const path of ['days/d', 'places/p', 'legs/l']) {
    const ref = doc(trip(db), path)
    await assertSucceeds(setDoc(ref, { order: 0 }))
    await assertSucceeds(updateDoc(ref, { order: 1 }))
    await assertSucceeds(deleteDoc(ref))
  }
  await seed(db => updateDoc(trip(db), { status: 'archived' }))
  for (const path of ['days/d', 'places/p', 'legs/l', 'places/p/photos/photo']) {
    await assertFails(setDoc(doc(trip(login(owner)), path), { order: 1 }))
  }
  await assertFails(deleteDoc(invite(login(owner))))
  await assertFails(setDoc(invite(login(owner), otherCode), makeInvite()))
  await assertFails(join(outsider))
})
test('only the active trip owner can issue and revoke exact seven-day invites', async () => {
  await join()
  const db = login(owner)
  await assertSucceeds(setDoc(invite(db, otherCode), makeInvite()))
  await assertFails(updateDoc(invite(db), { createdAt: Timestamp.now() }))
  await assertFails(deleteDoc(invite(login(guest))))
  await assertSucceeds(deleteDoc(invite(db, otherCode)))
  await assertFails(setDoc(invite(login(guest), otherCode), { ...makeInvite(), createdBy: guest }))
  await assertFails(setDoc(invite(db, 'short'), makeInvite()))
  for (const bad of [
    { createdBy: outsider }, { extra: true }, { createdAt: Timestamp.fromMillis(0) },
    { expiresAt: Timestamp.fromMillis(Date.now() + week - 30000) },
    { expiresAt: Timestamp.fromMillis(Date.now() + week + 30000) }, makeInvite(Date.now() + 60000),
  ]) await assertFails(setDoc(invite(db, otherCode), { ...makeInvite(), ...bad }))
})
test('valid anonymous and Google joins preserve others and count concurrent arrivals', async () => {
  await assertSucceeds(join())
  const results = await Promise.allSettled([outsider, 'fictional-fourth'].map(uid =>
    updateDoc(trip(login(uid)), joining(uid, code, 'google'))))
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'permission-denied')
  const data = (await getDoc(trip(login(guest)))).data()
  assert.equal(data.memberUids.length, 3)
  assert.equal(data.memberAuth[data.memberUids[2]], 'google')
  assert.ok(data.memberLastSeen[guest] instanceof Timestamp)
})
test('nonexistent, foreign, expired and revoked invites cannot admit a member', async () => {
  await assertFails(updateDoc(trip(login(guest, 'anonymous')), joining(guest, otherCode)))
  await seed(db => setDoc(trip(db, 'other-trip'), makeTrip()))
  await assertFails(updateDoc(trip(login(guest, 'anonymous'), 'other-trip'), joining(guest)))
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
  ]) await assertFails(updateDoc(trip(login(guest, 'anonymous')), { ...valid, ...change }))
  await join()
  await assertFails(updateDoc(trip(login(guest)), new FieldPath('memberNames', guest), '改名', 'lastJoinCode', code))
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
test('owner removes all and only the departing membership fields and can delete the trip', async () => {
  await join()
  await join(outsider)
  const ref = trip(login(owner))
  await assertFails(updateDoc(trip(login(guest)), remove(outsider)))
  await assertFails(updateDoc(ref, remove(owner)))
  await assertFails(updateDoc(ref, { memberUids: arrayRemove(guest) }))
  await assertFails(updateDoc(ref, { ...remove(guest), ['memberNames.' + outsider]: '改名' }))
  await assertSucceeds(updateDoc(ref, remove(guest)))
  await assertFails(getDoc(trip(login(guest))))
  await assertFails(deleteDoc(trip(login(outsider))))
  const batch = writeBatch(ref.firestore)
  batch.delete(invite(ref.firestore)).delete(ref)
  await assertSucceeds(batch.commit())
})
