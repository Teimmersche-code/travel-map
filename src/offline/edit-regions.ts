import { runTransaction, serverTimestamp } from 'firebase/firestore'
import { db } from '../firebase/client'
import { observeResult } from '../firebase/operations'
import type { Region } from '../model'
import { tripRef } from '../trips/data'
import { offlineHint } from '../trips/online'
import { isRegionList } from './regions'

export function changeTripRegion(id: string, region: Region, include: boolean) {
  if (!navigator.onLine) throw new Error(offlineHint)
  const ref = tripRef(id)
  return observeResult('寫入', ref.path, runTransaction(db, async transaction => {
    const current: unknown = (await transaction.get(ref)).get('offlineRegions')
    if (!isRegionList(current)) throw new Error('行程的離線地圖清單格式錯誤。')
    if (current.some(item => item.file === region.file) === include) return
    const next = include ? [...current, region] : current.filter(item => item.file !== region.file)
    if (!isRegionList(next)) throw new Error('離線地圖格式錯誤或已超過 10 張。')
    transaction.update(ref, { offlineRegions: next, updatedAt: serverTimestamp() })
  }))
}
