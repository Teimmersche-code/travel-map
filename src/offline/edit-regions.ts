import { runTransaction, serverTimestamp } from 'firebase/firestore'
import { db } from '../firebase/client'
import { observeResult } from '../firebase/operations'
import type { Region } from '../model'
import { tripRef } from '../trips/data'
import { offlineHint } from '../trips/online'
import { normalizeRegions, regionLimit } from './regions'

export const mapLimitMessage = '一個行程最多 10 張地圖'

function editTripMaps<T>(id: string, edit: (current: Region[]) => { next: Region[]; result: T }) {
  if (!navigator.onLine) throw new Error(offlineHint)
  const ref = tripRef(id)
  return observeResult('寫入', ref.path, runTransaction(db, async transaction => {
    const snapshot = await transaction.get(ref)
    const current = normalizeRegions(snapshot.get('offlineRegions'))
    if (!current) throw new Error('行程的離線地圖清單格式錯誤。')
    if (snapshot.get('status') !== 'active') throw new Error('行程已封存。')
    const { next, result } = edit(current)
    if (next.length > regionLimit) throw new Error(mapLimitMessage)
    if (next.length !== current.length || next.some((item, index) => item !== current[index])) {
      transaction.update(ref, { offlineRegions: next, updatedAt: serverTimestamp() })
    }
    return result
  }))
}

export function joinTripMaps(id: string, host: readonly Region[], select: (current: Region[]) => Region[]) {
  const files = new Set(host.map(region => region.file))
  return editTripMaps(id, current => {
    const added = select(current)
    return added.length
      ? { next: [...current.filter(region => files.has(region.file)), ...added], result: added }
      : { next: current, result: added }
  })
}

export function removeTripMap(id: string, file: string) {
  return editTripMaps(id, current => ({ next: current.filter(region => region.file !== file), result: undefined }))
}
