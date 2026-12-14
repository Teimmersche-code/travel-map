import { FirebaseError } from 'firebase/app'
import type { User } from 'firebase/auth'
import {
  collection, doc, getDocFromServer, runTransaction, serverTimestamp, type DocumentData, type DocumentReference,
} from 'firebase/firestore'
import { optionBatchSize } from '../firebase/cascade'
import { observeResult } from '../firebase/operations'
import type { Day, Leg, LegOption, Place, Trip } from '../model'
import { canCreate, createTrip, trips } from './data'
import { backupFilename } from './download'
import { offlineHint } from './online'
import { serverDocument, serverDocuments } from './server-data'
import { makeTripBackup, optionWriteBatches, readBackupTimestamp, remapTripBackup, validateTripBackup } from './trip-json'
import { tripNameLimit } from './import-name'

export async function exportTrip(ref: DocumentReference) {
  async function rows<T>(kind: string) {
    const target = collection(ref, kind)
    return (await serverDocuments(target, target.path)).docs.map(row => ({ ...row.data() as T, id: row.id }))
  }
  const [root, days, places, legs, legOptions] = await Promise.all([
    serverDocument(ref), rows<Day>('days'), rows<Place>('places'), rows<Leg>('legs'), rows<LegOption>('legOptions'),
  ])
  const now = new Date()
  const data = makeTripBackup({ trip: root.data() as Trip, days, places, legs, legOptions }, now)
  return new File([JSON.stringify(data, null, 2)], backupFilename(data.trip.name, '.export.json', now), { type: 'application/json' })
}

type Write = { ref: DocumentReference; data: DocumentData }

export async function prepareTripImport(user: User, file: File, profile: { name: string; chosen?: string }) {
  if (!navigator.onLine) throw new Error(offlineHint)
  if (!canCreate(user)) throw new Error('此帳號無法建立行程。')
  let input: unknown
  try { input = JSON.parse(await file.text()) }
  catch { throw new Error('匯入檔 · 無法讀取 JSON') }

  const { backup, movedPlaces } = validateTripBackup(input)
  const ref = doc(trips)
  const plan = remapTripBackup(backup, kind => doc(collection(ref, kind)).id)
  const { offlineRegions, ...details } = plan.trip
  const edited = () => ({ updatedAt: serverTimestamp(), updatedBy: user.uid })
  function toWrites(kind: string, rows: ({ id: string } & DocumentData)[]): Write[] {
    return rows.map(({ id, ...data }) => ({ ref: doc(ref, kind, id), data }))
  }
  const children = [
    ...toWrites('days', plan.days),
    ...toWrites('places', plan.places.map(place => ({ ...place, ...edited() }))),
    ...toWrites('legs', plan.legs.map(({ draftFetchedAt, ...leg }) => ({
      ...leg, ...edited(), draftFetchedAt: draftFetchedAt ? readBackupTimestamp(draftFetchedAt) : null,
    }))),
  ]
  const steps: Write[][] = []
  for (let offset = 0; offset < children.length; offset += 40) steps.push(children.slice(offset, offset + 40))
  // Await each commit so options from the same leg receive ordered server timestamps.
  for (const batch of optionWriteBatches(plan.legOptions, optionBatchSize)) {
    steps.push(toWrites('legOptions', batch.map(({ fetchedAt, ...option }) => ({
      ...option, ...edited(), fetchedAt: fetchedAt ? readBackupTimestamp(fetchedAt) : null, createdAt: serverTimestamp(),
    }))))
  }
  let hasTrip = false
  let createAttempted = false
  let step = 0
  let completed = 0
  const total = children.length + plan.legOptions.length + 1
  async function resume(name: string, progress: (done: number, total: number) => void) {
    if (!navigator.onLine) throw new Error(offlineHint)
    if (!name.trim() || name.length > tripNameLimit) throw new Error('請輸入 100 字以內的行程名稱。')
    if (!hasTrip) {
      if (createAttempted) {
        const existing = await getDocFromServer(ref).catch(error => {
          if (!(error instanceof FirebaseError) || error.code !== 'permission-denied') throw error
        })
        hasTrip = existing?.get('ownerUid') === user.uid
      }
      if (!hasTrip) {
        createAttempted = true
        await createTrip(user, { ...details, name: name.trim() }, profile, ref)
        hasTrip = true
      }
    }
    if (!completed) {
      if (offlineRegions.length) await observeResult('寫入', ref.path, runTransaction(ref.firestore, async transaction => {
        await transaction.get(ref)
        transaction.update(ref, { offlineRegions, updatedAt: serverTimestamp() })
      }), '匯入行程 ' + name)
      completed = 1
    }
    progress(completed, total)
    while (step < steps.length) {
      if (!navigator.onLine) throw new Error(offlineHint)
      const batch = steps[step]
      await observeResult('寫入', ref.path, runTransaction(ref.firestore, async transaction => {
        const [parent, ...existing] = await Promise.all([transaction.get(ref), ...batch.map(item => transaction.get(item.ref))])
        if (parent.get('ownerUid') !== user.uid || parent.get('status') !== 'active') {
          throw new Error('請確認未完成的行程仍為一般狀態。')
        }
        for (const [index, item] of batch.entries()) {
          if (!existing[index].exists()) transaction.set(item.ref, item.data)
        }
        transaction.update(ref, { updatedAt: serverTimestamp() })
      }), '匯入行程 ' + name)
      step++
      progress(completed += batch.length, total)
    }
  }
  const summary = { ...details, days: plan.days.length, places: plan.places.length, legs: plan.legs.length }
  return { ref, movedPlaces, summary, resume, hasTrip: () => hasTrip }
}
