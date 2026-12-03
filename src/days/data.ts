import { watchQuery } from '../firebase/subscriptions'
import { observeResult } from '../firebase/operations'
import {
  collection, doc, getDocsFromServer, query, runTransaction, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore'
import { db } from '../firebase/client'
import type { Day, Place } from '../model'
import { tripRef } from '../trips/data'
import type { DayEntry } from './schedule'

const daysRef = (tripId: string) => collection(tripRef(tripId), 'days')
const dayRef = (tripId: string, id: string) => doc(daysRef(tripId), id)

export function watchDays(tripId: string, receive: (days: DayEntry[], pending: number) => void, status: (retrying: boolean) => void) {
  return watchQuery(daysRef(tripId), daysRef(tripId).path, snapshot => receive(snapshot.docs.map(item => ({
    ...item.data() as Day, id: item.id,
  })), snapshot.docs.filter(item => item.metadata.hasPendingWrites).length), status)
}

export function saveDay(tripId: string, day: Day, existing?: DayEntry, displaced?: DayEntry) {
  if (existing && !displaced) {
    const fields = {
      ...(day.title !== existing.title && { title: day.title }),
      ...(day.color !== existing.color && { color: day.color }),
      ...(day.date !== existing.date && { date: day.date }),
    }
    return Object.keys(fields).length ? observeResult('寫入', dayRef(tripId, existing.id).path, updateDoc(dayRef(tripId, existing.id), fields)) : Promise.resolve()
  }
  if (!displaced) return observeResult('寫入', daysRef(tripId).path, setDoc(doc(daysRef(tripId)), day), '天數 ' + day.title)
  const batch = writeBatch(db)
  if (existing) batch.update(dayRef(tripId, existing.id), { date: day.date })
  else batch.set(doc(daysRef(tripId)), day)
  batch.update(dayRef(tripId, displaced.id), { date: existing?.date ?? null })
  return observeResult('寫入', daysRef(tripId).path, batch.commit(), '天數 ' + day.title + '、' + displaced.title)
}

export function dayPlaces(tripId: string, id: string) {
  return observeResult('讀取', tripRef(tripId).path + '/places', getDocsFromServer(query(collection(tripRef(tripId), 'places'), where('dayId', '==', id))))
}

export async function deleteDay(tripId: string, id: string, uid: string, places: Awaited<ReturnType<typeof dayPlaces>>) {
  const [current, candidates] = await Promise.all([
    dayPlaces(tripId, id),
    observeResult('讀取', tripRef(tripId).path + '/places', getDocsFromServer(query(collection(tripRef(tripId), 'places'), where('dayId', '==', null)))),
  ])
  const confirmed = new Set(places.docs.map(item => item.id))
  if (current.size !== confirmed.size || current.docs.some(item => !confirmed.has(item.id))) {
    throw new Error('places-changed')
  }
  const order = candidates.docs.reduce((max, item) => Math.max(max, (item.data() as Place).order), -1)
  const ref = dayRef(tripId, id)
  await observeResult('寫入', ref.path, runTransaction(db, async transaction => {
    const [day, ...affected] = await Promise.all([transaction.get(ref), ...current.docs.map(item => transaction.get(item.ref))])
    if (!day.exists()) return
    if (affected.some(item => item.get('dayId') !== id)) throw new Error('places-changed')
    affected.sort((a, b) => Number(a.get('order')) - Number(b.get('order')))
    affected.forEach((item, index) => {
      transaction.update(item.ref, { dayId: null, order: order + index + 1, updatedAt: serverTimestamp(), updatedBy: uid })
    })
    transaction.delete(ref)
  }))
}
