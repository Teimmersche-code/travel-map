import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import {
  Bytes, FieldPath, Timestamp, arrayUnion, collection, deleteDoc, doc, getDoc, getDocs,
  serverTimestamp, setDoc, setLogLevel, updateDoc
} from 'firebase/firestore'

const projectId = 'travel-map-ba5ce'
const owner = 'fictional-owner'
const guest = 'fictional-guest'
const other = 'fictional-other'
const fourth = 'fictional-fourth'
const trip = 'fictional-starlight'
const code = 'AAAAAAAAAAAAAAAAAAAAAQ'
const expiredCode = 'BBBBBBBBBBBBBBBBBBBBBA'
const missingCode = 'CCCCCCCCCCCCCCCCCCCCCA'
const newCode = 'DDDDDDDDDDDDDDDDDDDDDA'
const validUntil = () => Timestamp.fromMillis(Date.now() + 60 * 60 * 1000)
let environment

const dbFor = (uid, provider = 'anonymous') => environment.authenticatedContext(uid, {
  firebase: { sign_in_provider: provider, identities: {} }
}).firestore()
const tripDoc = (db, id = trip) => doc(db, 'trips', id)
const inviteDoc = (db, token = code, id = trip) => doc(db, 'trips', id, 'invites', token)
const tripData = (uid = owner) => ({
  name: '星港測試行程', ownerUid: uid, status: 'active', lastJoinCode: null,
  memberUids: [uid], memberNames: { [uid]: '北辰' }, memberAuth: { [uid]: 'google' }
})
const seed = (work) => environment.withSecurityRulesDisabled(context => work(context.firestore()))
const inviteData = (uid = owner, expiresAt = validUntil()) => ({
  createdAt: serverTimestamp(), expiresAt, createdBy: uid
})
const joining = (uid = guest, token = code, method = 'code') => ({
  memberUids: [owner, uid],
  memberNames: { [owner]: '北辰', [uid]: '星旅' },
  memberAuth: { [owner]: 'google', [uid]: method },
  lastJoinCode: token
})

function joinAs(uid, token = code, method = 'code', id = trip) {
  const db = dbFor(uid, method === 'google' ? 'google.com' : 'anonymous')
  return updateDoc(tripDoc(db, id),
    'memberUids', arrayUnion(uid),
    new FieldPath('memberNames', uid), '星旅',
    new FieldPath('memberAuth', uid), method,
    'lastJoinCode', token)
}

before(async () => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080', 'Run npm run test:emulator against the local emulator.')
  setLogLevel('silent')
  environment = await initializeTestEnvironment({
    projectId,
    firestore: {
      host: '127.0.0.1', port: 8080,
      rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8')
    }
  })
})
beforeEach(async () => {
  await environment.clearFirestore()
  await seed(async db => {
    await setDoc(tripDoc(db), tripData())
    await setDoc(inviteDoc(db), inviteData())
    await setDoc(inviteDoc(db, expiredCode), inviteData(owner, Timestamp.fromMillis(Date.now() - 5000)))
  })
})
after(async () => { await environment?.cleanup() })

test('Google user creates a trip with only their own owner membership', async () => {
  const db = dbFor(owner, 'google.com')
  await assertSucceeds(setDoc(tripDoc(db, 'fictional-new'), tripData()))
  await assertSucceeds(getDoc(tripDoc(db, 'fictional-new')))
})

test('anonymous user cannot create a trip', async () => {
  const db = dbFor(guest)
  await assertFails(setDoc(tripDoc(db, 'fictional-new'), tripData(guest)))
})

test('Google create cannot attribute ownership to someone else or add extra members', async () => {
  const db = dbFor(owner, 'google.com')
  await assertFails(setDoc(tripDoc(db, 'fictional-new'), tripData(guest)))
  await assertFails(setDoc(tripDoc(db, 'fictional-new'), { ...tripData(), ...joining(), lastJoinCode: null }))
})

test('valid invite lets the anonymous client join without reading the trip or invite first', async () => {
  const db = dbFor(guest)
  await assertFails(getDoc(tripDoc(db)))
  await assertFails(getDoc(inviteDoc(db)))
  await assertSucceeds(joinAs(guest))
  assert.deepEqual((await assertSucceeds(getDoc(tripDoc(db)))).data().memberUids, [owner, guest])
  await assertSucceeds(getDoc(inviteDoc(db)))
})

test('Google may join with a valid invite and the Google membership label', async () => {
  await assertSucceeds(joinAs(guest, code, 'google'))
  const trip = await assertSucceeds(getDoc(tripDoc(dbFor(guest, 'google.com'))))
  assert.equal(trip.data().memberAuth[guest], 'google')
})

test('linking an existing UID to Google keeps access and the original join method', async () => {
  await assertSucceeds(joinAs(guest))
  const snapshot = await assertSucceeds(getDoc(tripDoc(dbFor(guest, 'google.com'))))
  assert.equal(snapshot.data().memberAuth[guest], 'code')
  await assertFails(getDoc(tripDoc(dbFor(other, 'google.com'))))
})

for (const [label, token] of [['expired', expiredCode], ['nonexistent', missingCode]]) {
  test(label + ' invite cannot join', async () => {
    await assertFails(joinAs(guest, token))
  })
}

test('valid code for a different trip cannot be used to join this trip', async () => {
  await seed(db => setDoc(tripDoc(db, 'fictional-unrelated'), tripData()))
  await assertFails(joinAs(guest, code, 'code', 'fictional-unrelated'))
})

test('a revoked invite cannot join', async () => {
  await assertSucceeds(deleteDoc(inviteDoc(dbFor(owner, 'google.com'))))
  await assertFails(joinAs(guest))
})

for (const [label, mutate] of [
  ['name', data => { data.name = '改寫名稱' }],
  ['extra field', data => { data.extra = true }],
  ['status', data => { data.status = 'archived' }],
  ['another member name', data => { data.memberNames[owner] = '改寫他人' }],
  ['another member auth', data => { data.memberAuth[owner] = 'code' }],
  ['owner UID', data => { data.ownerUid = guest }],
  ['another UID', data => { Object.assign(data, joining(other)) }],
  ['second new UID', data => {
    data.memberUids.push(other)
    data.memberNames[other] = '另一位旅伴'
    data.memberAuth[other] = 'code'
  }],
  ['duplicate UID', data => { data.memberUids.push(guest) }],
  ['mismatched auth label', data => { data.memberAuth[guest] = 'google' }]
]) {
  test('join cannot change ' + label, async () => {
    const data = joining()
    mutate(data)
    await assertFails(updateDoc(tripDoc(dbFor(guest)), data))
  })
}

test('maximum three members including when eligibility changes concurrently', async () => {
  await assertSucceeds(joinAs(guest))
  const results = await Promise.allSettled([joinAs(other), joinAs(fourth)])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  const failures = results.filter(result => result.status === 'rejected')
  assert.equal(failures.length, 1)
  assert.equal(failures[0].reason.code, 'permission-denied')
  assert.equal((await getDoc(tripDoc(dbFor(owner, 'google.com')))).data().memberUids.length, 3)
})

test('already admitted member cannot reuse a valid invite to change join fields', async () => {
  await assertSucceeds(joinAs(guest))
  await assertFails(updateDoc(tripDoc(dbFor(guest)), new FieldPath('memberNames', guest), '重寫名字', 'lastJoinCode', code))
})

test('nonmember and unauthenticated users cannot read or list invites', async () => {
  const nonmember = dbFor(guest)
  await assertFails(getDoc(inviteDoc(nonmember)))
  await assertFails(getDocs(collection(nonmember, 'trips', trip, 'invites')))
  await assertFails(getDoc(inviteDoc(environment.unauthenticatedContext().firestore())))
})

test('owner can create an invite and member cannot create, update, or delete one', async () => {
  await assertSucceeds(joinAs(guest))
  const db = dbFor(owner, 'google.com')
  const member = dbFor(guest)
  await assertSucceeds(setDoc(inviteDoc(db, newCode), inviteData()))
  await assertFails(setDoc(inviteDoc(member, missingCode), inviteData(guest)))
  await assertFails(updateDoc(inviteDoc(member), { expiresAt: validUntil() }))
  await assertFails(deleteDoc(inviteDoc(member)))
})

test('owner invite must use current server timestamp and expire within seven days', async () => {
  const ref = inviteDoc(dbFor(owner, 'google.com'), newCode)
  const eightDays = Timestamp.fromMillis(Date.now() + 8 * 86400000)
  await assertFails(setDoc(ref, inviteData(owner, eightDays)))
  await assertFails(setDoc(ref, inviteData(other)))
  await assertFails(setDoc(ref, { ...inviteData(), createdAt: Timestamp.fromMillis(0) }))
})

test('only owner can manage members and archive, and owner cannot bypass invite admission', async () => {
  await assertSucceeds(joinAs(guest))
  const ownerDb = dbFor(owner, 'google.com')
  const member = dbFor(guest)
  await assertFails(updateDoc(tripDoc(member), { status: 'archived' }))
  await assertFails(deleteDoc(tripDoc(member)))
  await assertFails(updateDoc(tripDoc(ownerDb), {
    memberUids: [owner, guest, other],
    memberNames: { [owner]: '北辰', [guest]: '星旅', [other]: '次星' },
    memberAuth: { [owner]: 'google', [guest]: 'code', [other]: 'code' }
  }))
  await assertSucceeds(updateDoc(tripDoc(ownerDb), {
    memberUids: [owner], memberNames: { [owner]: '北辰' }, memberAuth: { [owner]: 'google' }, status: 'archived'
  }))
  await assertFails(getDoc(tripDoc(member)))
  await assertFails(joinAs(other))
  await assertFails(setDoc(inviteDoc(ownerDb, newCode), inviteData()))
  await assertSucceeds(deleteDoc(tripDoc(ownerDb)))
})

test('Google user can create, read, update and delete their own offline note', async () => {
  const mine = doc(dbFor(guest, 'google.com'), 'spikeUsers', guest)
  await assertSucceeds(setDoc(mine, { note: '虛構測試' }))
  await assertSucceeds(updateDoc(mine, { note: '修改' }))
  assert.equal((await assertSucceeds(getDoc(mine))).data().note, '修改')
  const foreign = doc(dbFor(other, 'google.com'), 'spikeUsers', guest)
  await assertFails(getDoc(foreign))
  await assertFails(updateDoc(foreign, { note: '他人' }))
  await assertFails(deleteDoc(foreign))
  await assertSucceeds(deleteDoc(mine))
})

const photoData = (size) => ({
  data: Bytes.fromUint8Array(new Uint8Array(size)), width: 1, height: 1,
  caption: '', order: 0, createdAt: serverTimestamp(), createdBy: guest
})
const photoDoc = (db, id) => doc(db, 'spikeUsers', guest, 'photos', id)

test('photo sample only accepts Google owner bytes at or below 900000', async () => {
  const photo = photoDoc(dbFor(guest, 'google.com'), '0')
  await assertSucceeds(setDoc(photo, photoData(900000)))
  await assertSucceeds(getDoc(photo))
  await assertFails(setDoc(photo, photoData(900001)))
  await assertFails(updateDoc(photo, { createdBy: other }))
  const foreign = photoDoc(dbFor(other, 'google.com'), '0')
  await assertFails(getDoc(foreign))
  await assertFails(setDoc(foreign, photoData(10)))
  await assertFails(deleteDoc(foreign))
  await assertSucceeds(deleteDoc(photo))
})

test('anonymous owner can read their own note and photos but cannot create, update or delete', async () => {
  const anon = dbFor(guest)
  const google = dbFor(guest, 'google.com')
  const note = doc(anon, 'spikeUsers', guest)
  const photo = photoDoc(anon, '0')

  await assertFails(setDoc(note, { note: '拒絕新增' }))
  await assertFails(setDoc(photo, photoData(10)))
  await assertSucceeds(setDoc(doc(google, 'spikeUsers', guest), { note: '可讀取的樣本' }))
  await assertSucceeds(setDoc(photoDoc(google, '0'), photoData(10)))

  assert((await assertSucceeds(getDoc(note))).exists())
  assert((await assertSucceeds(getDoc(photo))).exists())
  await assertFails(updateDoc(note, { note: '拒絕修改' }))
  await assertFails(updateDoc(photo, { caption: '拒絕修改' }))
  await assertFails(deleteDoc(note))
  await assertFails(deleteDoc(photo))
})

test('Google owner can fill all five numbered photo slots but cannot create a sixth or use other IDs', async () => {
  const google = dbFor(guest, 'google.com')
  const ids = ['0', '1', '2', '3', '4']
  for (const id of ['5', 'fictional-photo', '04']) {
    await assertFails(setDoc(photoDoc(google, id), photoData(10)))
  }
  for (const id of ids) await assertSucceeds(setDoc(photoDoc(google, id), photoData(10)))
  await assertFails(setDoc(photoDoc(google, '5'), photoData(10)))
  const photos = await assertSucceeds(getDocs(collection(dbFor(guest), 'spikeUsers', guest, 'photos')))
  assert.deepEqual(photos.docs.map(photo => photo.id).sort(), ids)
  await assertSucceeds(updateDoc(photoDoc(google, '4'), { caption: '第五個欄位' }))
})

test('Google owner cannot update or delete a photo outside the five numbered slots', async () => {
  await seed(db => setDoc(photoDoc(db, '5'), photoData(10)))
  const photo = photoDoc(dbFor(guest, 'google.com'), '5')
  await assertFails(updateDoc(photo, { caption: '拒絕修改' }))
  await assertFails(deleteDoc(photo))
})
