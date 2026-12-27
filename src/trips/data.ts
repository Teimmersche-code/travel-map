import { observeResult } from '../firebase/operations'
import type { User } from 'firebase/auth'
import {
  arrayRemove, arrayUnion, collection, deleteField, doc, FieldPath, getDocsFromServer,
  query, runTransaction, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch, type WriteBatch,
} from 'firebase/firestore'
import { auth, db } from '../firebase/client'
import { deleteTripCascade } from '../firebase/cascade'
import type { Trip } from '../model'
import { newCode } from './invite'
import { offlineHint } from './online'
import { isCountryList } from './countries'
import { serverDocuments } from './server-data'
import { normalizeRegions } from '../offline/regions'
import { removePreparation } from '../offline/preparation-record'
import { profileCopyChanges, type PersonalProfile } from './profile-copy'

export const trips = collection(db, 'trips')
export const memberTrips = (uid: string) => query(trips, where('memberUids', 'array-contains', uid))
export const tripRef = (id: string) => doc(trips, id)
export const profileRef = (uid: string) => doc(db, 'users', uid)
// A deletion transaction retries if a child is added after it reads the trip.
export function markTripChildCreated(batch: WriteBatch, id: string) {
  batch.update(tripRef(id), { updatedAt: serverTimestamp() })
}
export type Details = Pick<Trip, 'name' | 'startDate' | 'endDate' | 'timezone' | 'countries'>
export type TripEntry = Trip & { id: string }
export function readTrip(id: string, data: unknown): TripEntry {
  const trip = data as Trip
  return { ...trip, id, countries: trip.countries ?? [], offlineRegions: normalizeRegions(trip.offlineRegions) ?? trip.offlineRegions }
}
declare const __TRIP_CREATORS__: string[]
export const canCreate = (user: User) => !user.isAnonymous && __TRIP_CREATORS__.includes(user.uid)

export async function createTrip(user: User, details: Details, profile: { name: string; chosen?: string }, ref = doc(trips)) {
  const { uid } = user
  const countries = details.countries ?? []
  if (!isCountryList(countries)) throw new Error('國家清單格式或數量不符。')
  await observeResult('寫入', ref.path, setDoc(ref, {
    ...details, countries, ownerUid: uid, memberUids: [uid], memberNames: { [uid]: profile.name.slice(0, 60) },
    ...(profile.chosen && { memberAvatars: { [uid]: profile.chosen } }),
    memberAuth: { [uid]: 'google' }, memberLastSeen: { [uid]: serverTimestamp() },
    lastJoinCode: null, status: 'active', archivedAt: null, photosPurged: false,
    offlineRegions: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }), '行程 ' + details.name)
  return ref
}

export async function editTrip(id: string, original: Details, details: Details) {
  const { countries, ...metadata } = details
  const prior = original.countries ?? []
  if (!isCountryList(countries)) throw new Error('國家清單格式或數量不符。')
  const fields: Partial<Details> = Object.fromEntries(Object.entries(metadata)
    .filter(([key, value]) => original[key as keyof typeof metadata] !== value))
  if (countries.length !== prior.length || countries.some((code, i) => code !== prior[i])) fields.countries = countries
  if (!Object.keys(fields).length) return Promise.resolve()
  return observeResult('寫入', tripRef(id).path, updateDoc(tripRef(id), { ...fields, updatedAt: serverTimestamp() }), '行程 ' + details.name)
}

export async function setTripArchived(trip: TripEntry, archived: boolean) {
  if (!navigator.onLine) throw new Error(offlineHint)
  const ref = tripRef(trip.id)
  await observeResult('寫入', ref.path, runTransaction(db, async transaction => {
    const status = (await transaction.get(ref)).get('status')
    const next = archived ? 'archived' : 'active'
    if (status === next) return
    transaction.update(ref, { status: next, archivedAt: archived ? serverTimestamp() : null, updatedAt: serverTimestamp() })
  }), '行程 ' + trip.name)
}

export function joinTrip(id: string, code: string, user: User, profile: PersonalProfile, createProfile: boolean) {
  const { name, avatar } = profile
  const ref = tripRef(id)
  const batch = writeBatch(db)
  batch.update(ref,
    'memberUids', arrayUnion(user.uid), 'lastJoinCode', code,
    new FieldPath('memberNames', user.uid), name,
    new FieldPath('memberAuth', user.uid), user.isAnonymous ? 'code' : 'google',
    new FieldPath('memberLastSeen', user.uid), serverTimestamp(),
    ...(avatar ? [new FieldPath('memberAvatars', user.uid), avatar] : []))
  batch.delete(doc(ref, 'invites', code))
  if (createProfile) {
    batch.set(profileRef(user.uid), { name, ...(avatar && { avatar }), updatedAt: serverTimestamp() })
  }
  return observeResult('寫入', ref.path, batch.commit())
}
export function removeMember(trip: TripEntry, uid: string) {
  const ref = tripRef(trip.id)
  return observeResult('寫入', ref.path, runTransaction(db, async transaction => {
    const snapshot = await transaction.get(ref)
    if (!snapshot.get('memberUids')?.includes(uid)) return
    const avatar = snapshot.get(new FieldPath('memberAvatars', uid))
    transaction.update(ref, 'memberUids', arrayRemove(uid),
      new FieldPath('memberNames', uid), deleteField(), new FieldPath('memberAuth', uid), deleteField(),
      new FieldPath('memberLastSeen', uid), deleteField(),
      ...(avatar !== undefined ? [new FieldPath('memberAvatars', uid), deleteField()] : []))
  }))
}

export async function saveMemberProfile(uid: string, name: string, chosen?: string) {
  const snapshot = await serverDocuments(memberTrips(uid), trips.path)
  const active = snapshot.docs.filter(row => row.get('status') === 'active')
  if (!navigator.onLine) throw new Error(offlineHint)
  const batch = writeBatch(db)
  batch.set(profileRef(uid), { name, ...(chosen && { avatar: chosen }), updatedAt: serverTimestamp() })
  for (const row of active) {
    batch.update(row.ref, new FieldPath('memberNames', uid), name,
      ...(chosen ? [new FieldPath('memberAvatars', uid), chosen] : []))
  }
  await observeResult('寫入', trips.path, batch.commit())
}

export async function refreshProfileCopy(id: string, uid: string, signal?: AbortSignal) {
  const ref = tripRef(id)
  await runTransaction(db, async transaction => {
    const profile = await transaction.get(profileRef(uid))
    const trip = await transaction.get(ref)
    signal?.throwIfAborted()
    const changes = profileCopyChanges(uid, trip.data() as Trip | undefined, profile.data() as PersonalProfile | undefined)
    if (!changes) return
    const fields = []
    if (changes.name) fields.push(new FieldPath('memberNames', uid), changes.name)
    if (changes.avatar) fields.push(new FieldPath('memberAvatars', uid), changes.avatar)
    transaction.update(ref, fields[0] as FieldPath, fields[1], ...fields.slice(2))
  })
}

const day = 86400000
export async function recordVisit(trip: TripEntry, uid: string, signal?: AbortSignal) {
  if (trip.status !== 'active' || !navigator.onLine || Date.now() - trip.memberLastSeen[uid].toMillis() <= day) return
  // Transactions require a live server and retry against a fresh read on concurrent visits.
  const ref = tripRef(trip.id)
  await observeResult('寫入', ref.path, runTransaction(db, async transaction => {
    const current = await transaction.get(ref)
    signal?.throwIfAborted()
    const seen = current.get(new FieldPath('memberLastSeen', uid)) as Timestamp | undefined
    if (navigator.onLine && current.get('status') === 'active' && seen && Date.now() - seen.toMillis() > day) {
      transaction.update(ref, new FieldPath('memberLastSeen', uid), serverTimestamp())
    }
  }))
}

export async function createInvite(id: string, uid: string) {
  const code = newCode()
  const ref = tripRef(id)
  const createdAt = Timestamp.now()
  const batch = writeBatch(db)
  batch.set(doc(ref, 'invites', code), {
    createdAt, expiresAt: Timestamp.fromMillis(createdAt.toMillis() + 7 * day), createdBy: uid,
  })
  markTripChildCreated(batch, id)
  await observeResult('寫入', ref.path, batch.commit())
  return code
}
export async function deleteTrip(id: string, progress: (deleted: number) => void) {
  if (!navigator.onLine) throw new Error('此功能需要網路')
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('請先登入再刪除行程。')
  const ref = tripRef(id)
  await observeResult('寫入', ref.path, deleteTripCascade(ref, uid, progress,
    (target, path) => observeResult('讀取', path, getDocsFromServer(target))))
  removePreparation(uid, id)
}
