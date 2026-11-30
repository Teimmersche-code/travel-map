import { addDoc, collection, serverTimestamp } from 'firebase/firestore'
import type { Place } from '../model'
import { tripRef } from '../trips/data'

export type PlaceFields = Omit<Place, 'updatedAt' | 'updatedBy'>
export const placesRef = (tripId: string) => collection(tripRef(tripId), 'places')
export const editedBy = (uid: string) => ({ updatedAt: serverTimestamp(), updatedBy: uid })

export async function addPlace(tripId: string, uid: string, data: PlaceFields) {
  return (await addDoc(placesRef(tripId), { ...data, ...editedBy(uid) })).id
}
