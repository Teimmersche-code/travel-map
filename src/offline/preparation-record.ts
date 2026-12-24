const prefix = 'travel-map/prepared/'
const accountKey = (uid: string) => prefix + encodeURIComponent(uid) + '/'
const keyFor = (uid: string, id: string) => accountKey(uid) + encodeURIComponent(id)

export type PreparationRecord = {
  completedAt?: number
  missingMaps?: number
  photos?: { data: boolean; ready: number; total: number; failedIds: string[] }
}

export function readPreparation(uid: string, id: string): PreparationRecord {
  try {
    const saved = JSON.parse(localStorage.getItem(keyFor(uid, id)) ?? 'null')
    if (!saved || typeof saved !== 'object') return {}
    const record: PreparationRecord = {}
    if (Number.isFinite(saved.completedAt) && saved.completedAt > 0) record.completedAt = saved.completedAt
    if (Number.isSafeInteger(saved.missingMaps) && saved.missingMaps >= 0) record.missingMaps = saved.missingMaps
    const photos = saved.photos
    if (typeof photos?.data === 'boolean' && Number.isSafeInteger(photos.ready) && Number.isSafeInteger(photos.total) &&
        photos.ready >= 0 && photos.total >= photos.ready && Array.isArray(photos.failedIds) &&
        photos.failedIds.every((id: unknown) => typeof id === 'string')) {
      record.photos = { data: photos.data, total: photos.total, ready: photos.ready, failedIds: photos.failedIds }
    }
    return record
  }
  catch { return {} }
}

export function savePreparation(uid: string, id: string, changes: PreparationRecord) {
  try { localStorage.setItem(keyFor(uid, id), JSON.stringify({ ...readPreparation(uid, id), ...changes })) }
  catch { /* Device storage is optional. */ }
}

export function removePreparation(uid: string, id: string) {
  try { localStorage.removeItem(keyFor(uid, id)) } catch { /* Device storage is optional. */ }
}

export function retainPreparations(uid: string, ids: readonly string[]) {
  try {
    const keep = new Set(ids.map(id => keyFor(uid, id)))
    const account = accountKey(uid)
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index)
      if (key?.startsWith(account) && !keep.has(key)) localStorage.removeItem(key)
    }
  } catch { /* Device storage is optional. */ }
}

export function clearPreparations() {
  try {
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index)
      if (key?.startsWith(prefix)) localStorage.removeItem(key)
    }
  } catch { /* Device storage is optional. */ }
}
