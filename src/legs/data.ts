import { onReadError, observeResult } from '../firebase/diagnostics'
import { collection, doc, getDocsFromServer, onSnapshot, query, serverTimestamp, setDoc, Timestamp,
  updateDoc, where, writeBatch, type DocumentReference } from 'firebase/firestore'
import { db } from '../firebase/client'
import type { Leg, LegOption, Segment } from '../model'
import { editedBy, placesRef } from '../places/data'
import { tripRef } from '../trips/data'
import { isValidSegments } from './segments'
import type { Draft } from './transitous'

export type LegEntry = Leg & { id: string }
export type OptionEntry = LegOption & { id: string }
export type InvalidOption = Pick<OptionEntry, 'id' | 'legId'>
export type Options = { valid: OptionEntry[]; invalid: InvalidOption[] }
type RouteFields = Pick<LegOption, 'segments' | 'durationMin' | 'distanceM' | 'queryDate' | 'departuresInWindow'>
type NewOption = RouteFields & Pick<LegOption, 'kind' | 'queryBasis' | 'fetchedAt'> & Partial<Pick<LegOption, 'manualMode' | 'timeSource'>>
type OptionUpdate = Omit<RouteFields, 'durationMin' | 'distanceM'> & Pick<LegOption, 'fetchedAt' | 'queryBasis'> &
  Partial<Pick<LegOption, 'durationMin' | 'distanceM' | 'timeSource'>>
export type OptionDetails = Partial<Pick<LegOption, 'note' | 'fare' | 'googleMapsUrl' | 'durationMin' | 'distanceM' | 'timeSource'>>
const legsRef = (id: string) => collection(tripRef(id), 'legs')
const optionsRef = (id: string) => collection(tripRef(id), 'legOptions')
export const legId = (from: string, to: string) => from + '_' + to

export function watchLegs(id: string, receive: (legs: LegEntry[], pending: number) => void, fail: () => void) {
  return onSnapshot(legsRef(id), { includeMetadataChanges: true }, snapshot => {
    const legs = snapshot.docs.map(item => ({ ...item.data({ serverTimestamps: 'estimate' }) as Leg, id: item.id }))
    receive(legs, snapshot.docs.filter(item => item.metadata.hasPendingWrites).length)
  }, onReadError(legsRef(id).path, fail))
}

export function watchOptions(id: string, receive: (options: Options, pending: number) => void, fail: () => void) {
  return onSnapshot(optionsRef(id), { includeMetadataChanges: true }, snapshot => {
    const options: Options = { valid: [], invalid: [] }
    for (const item of snapshot.docs) {
      const data = item.data({ serverTimestamps: 'estimate' })
      if (isValidSegments(data.segments)) options.valid.push({ ...data as LegOption, id: item.id })
      else if (typeof data.legId === 'string') options.invalid.push({ id: item.id, legId: data.legId })
    }
    options.valid.sort((a, b) => a.createdAt.seconds - b.createdAt.seconds ||
      a.createdAt.nanoseconds - b.createdAt.nanoseconds || a.id.localeCompare(b.id))
    receive(options, snapshot.docs.filter(item => item.metadata.hasPendingWrites).length)
  }, onReadError(optionsRef(id).path, fail))
}

export function saveLeg(id: string, uid: string, fromPlaceId: string, toPlaceId: string, draft: Draft) {
  return observeResult('寫入', doc(legsRef(id), legId(fromPlaceId, toPlaceId)).path, setDoc(doc(legsRef(id), legId(fromPlaceId, toPlaceId)), {
    fromPlaceId, toPlaceId, ...draft, draftFetchedAt: null, ...editedBy(uid),
  }, { merge: true }))
}

export function updateDraft(id: string, uid: string, connectionId: string, draft: Draft) {
  return observeResult('寫入', doc(legsRef(id), connectionId).path, updateDoc(doc(legsRef(id), connectionId), {
    ...draft, draftFetchedAt: draft.draftKind === 'pending' ? null : Timestamp.now(), ...editedBy(uid),
  }))
}

function assertSegments(segments: Segment[]) {
  if (!isValidSegments(segments)) throw new Error('方案分段格式錯誤，無法儲存。')
}

export function addOption(id: string, uid: string, connectionId: string, input: NewOption, first: boolean) {
  assertSegments(input.segments)
  const batch = writeBatch(db)
  const option = doc(optionsRef(id))
  batch.set(option, {
    manualMode: null, timeSource: 'transitous', ...input, legId: connectionId, routeEdited: false,
    lastDeparture: null, lastDepartureDate: null, fare: '', googleMapsUrl: null, note: '',
    createdAt: serverTimestamp(), ...editedBy(uid),
  })
  if (first) batch.update(doc(legsRef(id), connectionId), { primaryOptionId: option.id, ...editedBy(uid) })
  return observeResult('寫入', option.path, batch.commit())
}

export function replaceOption(id: string, uid: string, optionId: string, input: OptionUpdate) {
  assertSegments(input.segments)
  return observeResult('寫入', doc(optionsRef(id), optionId).path, updateDoc(doc(optionsRef(id), optionId), { ...input, ...editedBy(uid) }))
}

export function updateOptionDetails(id: string, uid: string, optionId: string, input: OptionDetails) {
  return observeResult('寫入', doc(optionsRef(id), optionId).path, updateDoc(doc(optionsRef(id), optionId), { ...input, ...editedBy(uid) }))
}

export function updateOptionRoute(id: string, uid: string, optionId: string,
  input: Pick<LegOption, 'segments' | 'distanceM' | 'routeEdited'>) {
  assertSegments(input.segments)
  return observeResult('寫入', doc(optionsRef(id), optionId).path, updateDoc(doc(optionsRef(id), optionId), { ...input, ...editedBy(uid) }))
}

export function setPrimary(id: string, uid: string, connectionId: string, optionId: string) {
  return observeResult('寫入', doc(legsRef(id), connectionId).path, updateDoc(doc(legsRef(id), connectionId), { primaryOptionId: optionId, ...editedBy(uid) }))
}

export function deleteOption(id: string, uid: string, connection: LegEntry, optionIds: string[], remainingPrimary?: string | null) {
  const batch = writeBatch(db)
  for (const optionId of optionIds) batch.delete(doc(optionsRef(id), optionId))
  if (remainingPrimary !== undefined) {
    batch.update(doc(legsRef(id), connection.id), { primaryOptionId: remainingPrimary, ...editedBy(uid) })
  }
  return observeResult('寫入', legsRef(id).path + "/" + connection.id, batch.commit())
}

export function deleteLeg(id: string, connectionId: string, options: readonly InvalidOption[]) {
  const batch = writeBatch(db)
  batch.delete(doc(legsRef(id), connectionId))
  for (const option of options) if (option.legId === connectionId) batch.delete(doc(optionsRef(id), option.id))
  return observeResult('寫入', legsRef(id).path + "/" + connectionId, batch.commit())
}

export async function deletePlaceWithRoutes(id: string, placeId: string) {
  const endpoints = await Promise.all(['fromPlaceId', 'toPlaceId'].map(field =>
    observeResult('讀取', legsRef(id).path, getDocsFromServer(query(legsRef(id), where(field, '==', placeId))))))
  const legs = new Map<string, DocumentReference>()
  for (const items of endpoints) for (const item of items.docs) legs.set(item.id, item.ref)
  const ids = [...legs.keys()]
  const reads = []
  for (let start = 0; start < ids.length; start += 30) {
    reads.push(observeResult('讀取', optionsRef(id).path, getDocsFromServer(query(optionsRef(id), where('legId', 'in', ids.slice(start, start + 30))))))
  }
  const options = await Promise.all(reads)
  const batch = writeBatch(db)
  batch.delete(doc(placesRef(id), placeId))
  for (const ref of legs.values()) batch.delete(ref)
  for (const items of options) for (const item of items.docs) batch.delete(item.ref)
  return observeResult('寫入', placesRef(id).path + "/" + placeId, batch.commit())
}
