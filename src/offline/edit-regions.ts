import { runTransaction, serverTimestamp } from 'firebase/firestore'
import { db } from '../firebase/client'
import { observeResult } from '../firebase/operations'
import type { Region } from '../model'
import { tripRef } from '../trips/data'
import { offlineHint } from '../trips/online'
import { normalizeRegions, regionLimit } from './regions'
import { requireFreshManifest } from './catalog'

export async function changeTripRegion(id: string, region: Region, include: boolean) {
  if (!navigator.onLine) throw new Error(offlineHint)
  const file = normalizeRegions([region])?.[0].file
  if (!file) throw new Error('離線地圖格式錯誤。')
  const remote = include ? (await requireFreshManifest()).find(item => item.file === file) : undefined
  if (include && !remote) throw new Error('這張地圖已從主機刪除')
  const ref = tripRef(id)
  return observeResult('寫入', ref.path, runTransaction(db, async transaction => {
    const current = normalizeRegions((await transaction.get(ref)).get('offlineRegions'))
    if (!current) throw new Error('行程的離線地圖清單格式錯誤。')
    if (current.some(item => item.file === file) === include) return
    const next = remote ? [...current, remote] : current.filter(item => item.file !== file)
    if (next.length > regionLimit) throw new Error('離線地圖格式錯誤或已超過 10 張。')
    transaction.update(ref, { offlineRegions: next, updatedAt: serverTimestamp() })
  }))
}
