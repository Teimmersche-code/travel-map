import { watchQuery } from '../firebase/subscriptions'
import { observeResult } from '../firebase/operations'
import { collection, doc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore'
import { db } from '../firebase/client'
import type { Place } from '../model'
import { markTripChildCreated, tripRef } from '../trips/data'

export type PlaceFields = Omit<Place, 'updatedAt' | 'updatedBy'>
export type PlaceEntry = Place & { id: string }
export const placesRef = (tripId: string) => collection(tripRef(tripId), 'places')
export const editedBy = (uid: string) => ({ updatedAt: serverTimestamp(), updatedBy: uid })

export async function addPlace(tripId: string, uid: string, data: PlaceFields) {
  const ref = doc(placesRef(tripId))
  const batch = writeBatch(db)
  batch.set(ref, { ...data, ...editedBy(uid) })
  markTripChildCreated(batch, tripId)
  await observeResult('寫入', ref.path, batch.commit(), '地點 ' + data.name)
  return ref.id
}

export function watchPlaces(tripId: string, receive: (places: PlaceEntry[], pending: number) => void, status: (retrying: boolean) => void) {
  return watchQuery(placesRef(tripId), placesRef(tripId).path, snapshot => receive(snapshot.docs.map(item => ({
    ...item.data({ serverTimestamps: 'estimate' }) as Place, id: item.id,
  })), snapshot.docs.filter(item => item.metadata.hasPendingWrites).length), status)
}

export function updatePlace(tripId: string, id: string, uid: string, fields: Partial<PlaceFields>) {
  if (!Object.keys(fields).length) return Promise.resolve()
  return observeResult('寫入', doc(placesRef(tripId), id).path, updateDoc(doc(placesRef(tripId), id), { ...fields, ...editedBy(uid) }))
}

export function reorderPlaces(tripId: string, uid: string, changes: { id: string, order: number }[]) {
  const batch = writeBatch(db)
  for (const { id, order } of changes) {
    batch.update(doc(placesRef(tripId), id), { order, ...editedBy(uid) })
  }
  return observeResult('寫入', placesRef(tripId).path, batch.commit(), '地點排序（' + changes.map(item => item.id).join('、') + '）')
}
