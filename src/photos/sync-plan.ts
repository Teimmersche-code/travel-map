import type { Timestamp } from 'firebase/firestore'

type PhotoVersion = { id: string; updatedAt?: Timestamp; pending: boolean; existsOnServer: boolean }

export function compareTimestamps(a: Timestamp, b: Timestamp) {
  return a.seconds - b.seconds || a.nanoseconds - b.nanoseconds
}

export function latestConfirmedPhoto(photos: PhotoVersion[]) {
  let latest: Timestamp | undefined
  for (const { updatedAt, pending } of photos) {
    if (!pending && updatedAt && (!latest || compareTimestamps(updatedAt, latest) > 0)) latest = updatedAt
  }
  return latest
}

export function photoQueryPlan(online: boolean, cached: PhotoVersion[]) {
  if (!online) return { kind: 'offline' } as const
  const since = latestConfirmedPhoto(cached)
  return since && cached.every(photo => photo.pending || photo.updatedAt)
    ? { kind: 'delta', since } as const : { kind: 'full' } as const
}

export function confirmedPhotoIds(photos: PhotoVersion[]) {
  return photos.filter(photo => photo.existsOnServer).map(photo => photo.id)
}

export function needsFullPhotoRefresh(cached: PhotoVersion[], delta: PhotoVersion[], serverCount: number) {
  const knownIds = new Set(confirmedPhotoIds(cached.concat(delta)))
  return knownIds.size !== serverCount
}
