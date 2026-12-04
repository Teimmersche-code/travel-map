import { observeResult } from '../firebase/operations'
import type { User } from 'firebase/auth'
import {
  addDoc, arrayRemove, arrayUnion, collection, deleteField, doc, FieldPath, getDocsFromServer, limit,
  query, runTransaction, serverTimestamp, Timestamp, updateDoc, writeBatch,
} from 'firebase/firestore'
import { db } from '../firebase/client'
import type { Trip } from '../model'
import { newCode } from './invite'

export const trips = collection(db, 'trips')
export const tripRef = (id: string) => doc(trips, id)
export type Details = Pick<Trip, 'name' | 'startDate' | 'endDate' | 'timezone'>
export type TripEntry = Trip & { id: string }
declare const __TRIP_CREATORS__: string[]
export const canCreate = (user: User) => !user.isAnonymous && __TRIP_CREATORS__.includes(user.uid)

export async function createTrip(user: User, details: Details) {
  const { uid } = user
  return observeResult('寫入', trips.path, addDoc(trips, {
    ...details, ownerUid: uid, memberUids: [uid], memberNames: { [uid]: (user.displayName?.trim() || '擁有者').slice(0, 60) },
    memberAuth: { [uid]: 'google' }, memberLastSeen: { [uid]: serverTimestamp() },
    lastJoinCode: null, status: 'active', archivedAt: null, photosPurged: false,
    offlineRegions: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }), '行程 ' + details.name)
}

export function editTrip(id: string, original: Details, details: Details) {
  const fields = Object.fromEntries(Object.entries(details).filter(([key, value]) => original[key as keyof Details] !== value))
  if (!Object.keys(fields).length) return Promise.resolve()
  return observeResult('寫入', tripRef(id).path, updateDoc(tripRef(id), { ...fields, updatedAt: serverTimestamp() }), '行程 ' + details.name)
}

export function joinTrip(id: string, code: string, user: User, name: string) {
  const ref = tripRef(id)
  const batch = writeBatch(db)
  batch.update(ref,
    'memberUids', arrayUnion(user.uid), 'lastJoinCode', code,
    new FieldPath('memberNames', user.uid), name,
    new FieldPath('memberAuth', user.uid), user.isAnonymous ? 'code' : 'google',
    new FieldPath('memberLastSeen', user.uid), serverTimestamp())
  batch.delete(doc(ref, 'invites', code))
  return observeResult('寫入', ref.path, batch.commit())
}
export function removeMember(id: string, uid: string) {
  return observeResult('寫入', tripRef(id).path, updateDoc(tripRef(id), 'memberUids', arrayRemove(uid),
    new FieldPath('memberNames', uid), deleteField(), new FieldPath('memberAuth', uid), deleteField(),
    new FieldPath('memberLastSeen', uid), deleteField()))
}

const day = 86400000
export async function recordVisit(trip: TripEntry, uid: string) {
  if (!navigator.onLine || Date.now() - trip.memberLastSeen[uid].toMillis() <= day) return
  // Transactions require a live server and retry against a fresh read on concurrent visits.
  const ref = tripRef(trip.id)
  await observeResult('寫入', ref.path, runTransaction(db, async transaction => {
    const seen = (await transaction.get(ref)).get(new FieldPath('memberLastSeen', uid)) as Timestamp | undefined
    if (navigator.onLine && seen && Date.now() - seen.toMillis() > day) {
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
  // The parent version lets concurrent trip deletion detect a newly issued invite.
  batch.update(ref, { updatedAt: serverTimestamp() })
  await observeResult('寫入', ref.path, batch.commit())
  return code
}
export async function deleteTrip(id: string) {
  const ref = tripRef(id)
  let finished = false
  while (!finished) {
    finished = await observeResult('寫入', ref.path, runTransaction(db, async transaction => {
      await transaction.get(ref)
      const invites = await observeResult('讀取', ref.path + '/invites', getDocsFromServer(query(collection(ref, 'invites'), limit(100))))
      invites.forEach(invite => transaction.delete(invite.ref))
      if (invites.size === 100) return false
      transaction.delete(ref)
      return true
    }))
  }
}
