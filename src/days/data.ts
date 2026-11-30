import {
  collection, doc, getDocsFromServer, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore'
import { db } from '../firebase/client'
import type { Day, Place } from '../model'
import { tripRef } from '../trips/data'
import type { DayEntry } from './schedule'

const daysRef = (tripId: string) => collection(tripRef(tripId), 'days')
const dayRef = (tripId: string, id: string) => doc(daysRef(tripId), id)

export function watchDays(tripId: string, receive: (days: DayEntry[], pending: number) => void, fail: () => void) {
  return onSnapshot(daysRef(tripId), { includeMetadataChanges: true }, snapshot => receive(snapshot.docs.map(item => ({
    ...item.data() as Day, id: item.id,
  })), snapshot.docs.filter(item => item.metadata.hasPendingWrites).length), fail)
}

export function saveDay(tripId: string, day: Day, existing?: DayEntry, displaced?: DayEntry) {
  if (existing && !displaced) {
    const fields = {
      ...(day.title !== existing.title && { title: day.title }),
      ...(day.color !== existing.color && { color: day.color }),
      ...(day.date !== existing.date && { date: day.date }),
    }
    return Object.keys(fields).length ? updateDoc(dayRef(tripId, existing.id), fields) : Promise.resolve()
  }
  if (!displaced) return setDoc(doc(daysRef(tripId)), day)
  const batch = writeBatch(db)
  if (existing) batch.update(dayRef(tripId, existing.id), { date: day.date })
  else batch.set(doc(daysRef(tripId)), day)
  batch.update(dayRef(tripId, displaced.id), { date: existing?.date ?? null })
  return batch.commit()
}

export function dayPlaces(tripId: string, id: string) {
  return getDocsFromServer(query(collection(tripRef(tripId), 'places'), where('dayId', '==', id)))
}

export async function deleteDay(tripId: string, id: string, uid: string, places: Awaited<ReturnType<typeof dayPlaces>>) {
  const candidates = await getDocsFromServer(query(collection(tripRef(tripId), 'places'), where('dayId', '==', null)))
  let order = candidates.docs.reduce((max, item) => Math.max(max, (item.data() as Place).order), -1)
  const batch = writeBatch(db)
  const affected = [...places.docs].sort((a, b) => Number(a.get('order')) - Number(b.get('order')))
  for (const item of affected) {
    batch.update(item.ref, { dayId: null, order: ++order, updatedAt: serverTimestamp(), updatedBy: uid })
  }
  batch.delete(dayRef(tripId, id))
  await batch.commit()
}
