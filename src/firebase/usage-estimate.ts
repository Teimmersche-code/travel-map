export const firestoreStorageLimit = 1024 ** 3

export type UsageInput = { id: string; name: string; documentBytes: number; photos: number }

export function summarizeUsage(trips: readonly UsageInput[], cachedPhotos: { count: number; bytes: number }) {
  const average = cachedPhotos.count ? cachedPhotos.bytes / cachedPhotos.count : 300_000
  const rows = trips.map(({ documentBytes, ...trip }) => ({ ...trip, bytes: Math.round(documentBytes + trip.photos * average) }))
    .sort((a, b) => b.bytes - a.bytes)
  return {
    trips: rows,
    bytes: rows.reduce((total, trip) => total + trip.bytes, 0),
    photos: rows.reduce((total, trip) => total + trip.photos, 0),
  }
}

export const exceedsStorageLimit = (used: number, additional: number) => used + additional > firestoreStorageLimit
