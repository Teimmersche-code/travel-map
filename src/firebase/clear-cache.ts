import {
  clearIndexedDbPersistence, collectionGroup, getDocsFromCache, limit, query, waitForPendingWrites,
} from 'firebase/firestore'
import { leavePage, prepareToLeave } from '../navigation'
import { getPendingPhotoPaths } from '../photos/data'
import { clearPreparations } from '../offline/preparation-record'
import { trips } from '../trips/data'
import { saveCacheClearResult, type CacheClearResult } from './cache-clear-result'
import { db } from './client'

export async function hasOfflineTripData() {
  for (const kind of ['days', 'places', 'legs', 'legOptions', 'photos']) {
    const snapshot = await getDocsFromCache(query(collectionGroup(db, kind), limit(1)))
    if (!snapshot.empty) return true
  }
  return false
}

export async function pendingCacheChanges(waiting: Promise<void>, uid: string) {
  let synced = false
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      waiting.then(() => { synced = true }),
      new Promise<void>(resolve => { timer = setTimeout(resolve, 250) }),
    ])
  } finally { clearTimeout(timer) }
  if (synced) return 0
  // Pending deletions can disappear from cached query results. The SDK queue
  // still blocks clearing in that case, even if no document can be counted.
  const groups = ['days', 'places', 'legs', 'legOptions', 'photos', 'invites'].map(kind => collectionGroup(db, kind))
  const snapshots = await Promise.all([trips, ...groups].map(target => getDocsFromCache(target)))
  if (synced) return 0
  const paths = new Set(snapshots.flatMap(snapshot =>
    snapshot.docs.filter(row => row.metadata.hasPendingWrites).map(row => row.ref.path)))
  for (const key of getPendingPhotoPaths()) if (key.startsWith(uid + '/')) paths.add(key.slice(uid.length + 1))
  return paths.size || 1
}

export const waitForCacheWrites = () => waitForPendingWrites(db)

export async function clearTripCache() {
  let result: CacheClearResult = 'failed'
  if (await prepareToLeave()) {
    try {
      await clearIndexedDbPersistence(db)
      clearPreparations()
      result = 'cleared'
    } catch { /* A different tab can still have the database open. */ }
  }
  try {
    saveCacheClearResult(result)
  } finally {
    await leavePage('/settings', { replace: true })
  }
}
