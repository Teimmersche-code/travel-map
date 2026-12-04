import { strToU8, Zip, ZipPassThrough } from 'fflate'
import {
  Bytes, collection, doc, runTransaction, serverTimestamp, Timestamp, type DocumentReference,
} from 'firebase/firestore'
import { photoBatchSize } from '../firebase/cascade'
import { observeResult } from '../firebase/operations'
import { countPhotos, estimateUsage } from '../firebase/usage'
import { exceedsStorageLimit } from '../firebase/usage-estimate'
import type { Photo } from '../model'
import { tripRef, type TripEntry } from '../trips/data'
import { backupFilename } from '../trips/download'
import { offlineHint } from '../trips/online'
import { serverDocument, serverDocuments } from '../trips/server-data'
import {
  photoArchiveFormat, photoArchivePath, readArchiveImages, selectArchivePhotos,
  type PhotoManifest, type SkippedPhoto,
} from './archive'
import { canDecodePhoto, photoLimit } from './process'

type Progress = (done: number, total: number) => void
type Backup = Awaited<ReturnType<typeof createPhotoBackup>>
const photosAt = (place: DocumentReference) => collection(place, 'photos')

async function tripPlaces(tripId: string) {
  const target = collection(tripRef(tripId), 'places')
  return (await serverDocuments(target, target.path)).docs
}

export async function photoArchiveCount(tripId: string) {
  let count = 0
  for (const place of await tripPlaces(tripId)) count += await countPhotos(photosAt(place.ref))
  return count
}

function sameArchive(value: unknown, expected: Timestamp) {
  return value instanceof Timestamp && value.isEqual(expected)
}

export async function createPhotoBackup(trip: TripEntry, progress: Progress) {
  const parent = await serverDocument(tripRef(trip.id))
  const archivedAt = parent.get('archivedAt')
  if (parent.get('status') !== 'archived' || parent.get('photosPurged') || !(archivedAt instanceof Timestamp)) {
    throw new Error('請先確認行程已封存，且照片尚未移出。')
  }
  const places = await tripPlaces(trip.id)
  let total = 0
  for (const place of places) total += await countPhotos(photosAt(place.ref))
  const exportedAt = new Date()
  const manifest: PhotoManifest = {
    format: photoArchiveFormat, version: 1, tripId: trip.id, tripName: parent.get('name'),
    exportedAt: exportedAt.toISOString(), photos: [],
  }
  const versions = new Map<string, Timestamp>()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  const zip = new Zip((error, data) => {
    if (error) throw error
    chunks.push(data.slice())
  })
  function addFile(name: string, data: Uint8Array) {
    const entry = new ZipPassThrough(name)
    zip.add(entry)
    entry.push(data, true)
  }
  progress(0, total)
  for (const place of places) {
    const target = photosAt(place.ref)
    const photos = await serverDocuments(target, target.path)
    for (const row of photos.docs) {
      const { data, caption, order, width, height, updatedAt } = row.data() as Photo
      const image = data.toUint8Array()
      const file = photoArchivePath(place.id, row.id)
      manifest.photos.push({ file, photoId: row.id, placeId: place.id, placeName: place.get('name'), caption, order, width, height, bytes: image.length })
      versions.set(row.ref.path, updatedAt)
      addFile(file, image)
      progress(manifest.photos.length, total)
    }
  }
  const current = await serverDocument(parent.ref)
  if (manifest.photos.length !== total || !sameArchive(current.get('archivedAt'), archivedAt) || current.get('photosPurged')) {
    throw new Error('備份期間照片或封存狀態有變動，請重新產生 zip。')
  }
  addFile('manifest.json', strToU8(JSON.stringify(manifest)))
  zip.end()
  return {
    archivedAt, versions,
    file: new File(chunks, backupFilename(manifest.tripName + '-照片', '.photos.zip', exportedAt), { type: 'application/zip' }),
  }
}

export async function purgePhotos(tripId: string, backup: Backup, progress: Progress) {
  const parent = tripRef(tripId)
  const places = await tripPlaces(tripId)
  const total = backup.versions.size
  let remaining = 0
  for (const place of places) remaining += await countPhotos(photosAt(place.ref))
  let deleted = Math.max(0, total - remaining)
  progress(deleted, total)
  for (const place of places) {
    const target = photosAt(place.ref)
    const pending = (await serverDocuments(target, target.path)).docs
    for (let start = 0; start < pending.length; start += photoBatchSize) {
      const batch = pending.slice(start, start + photoBatchSize)
      if (!navigator.onLine) throw new Error(offlineHint)
      await observeResult('寫入', target.path, runTransaction(parent.firestore, async transaction => {
        const [current, ...photos] = await Promise.all([transaction.get(parent), ...batch.map(row => transaction.get(row.ref))])
        if (current.get('status') !== 'archived' || !sameArchive(current.get('archivedAt'), backup.archivedAt)) {
          throw new Error('行程的封存狀態已變更，請重新產生 zip。')
        }
        for (const photo of photos) {
          if (!photo.exists()) continue
          const saved = backup.versions.get(photo.ref.path)
          if (!saved || !sameArchive(photo.get('updatedAt'), saved)) throw new Error('發現尚未備份的照片，請重新產生 zip。')
          transaction.delete(photo.ref)
        }
      }), '釋放照片空間')
      deleted += batch.length
      progress(Math.min(total, deleted), total)
    }
    if (await countPhotos(target)) throw new Error('尚有照片未刪除，請再試一次。')
  }
  await observeResult('寫入', parent.path, runTransaction(parent.firestore, async transaction => {
    const current = await transaction.get(parent)
    if (!sameArchive(current.get('archivedAt'), backup.archivedAt)) throw new Error('行程的封存狀態已變更。')
    if (!current.get('photosPurged')) transaction.update(parent, { photosPurged: true, updatedAt: serverTimestamp() })
  }), '釋放照片空間')
}

export async function restorePhotoBackup(tripId: string, uid: string, zip: Uint8Array, manifest: PhotoManifest, progress: Progress) {
  const parent = tripRef(tripId)
  const places = await tripPlaces(tripId)
  const selected = await selectArchivePhotos(manifest, new Set(places.map(row => row.id)), readArchiveImages(zip, manifest), canDecodePhoto)
  let additional = 0
  for (const place of places) {
    const group = selected.photos.get(place.id)
    if (!group) continue
    const target = photosAt(place.ref)
    const existing = (await serverDocuments(target, target.path)).docs
    const existingIds = new Set(existing.map(photo => photo.id))
    const missing = group.filter(photo => !existingIds.has(photo.entry.photoId))
    additional += missing.slice(0, Math.max(0, photoLimit - existing.length)).reduce((sum, photo) => sum + photo.data.length, 0)
  }
  const usage = await estimateUsage(uid)
  if (exceedsStorageLimit(usage.bytes, additional)) throw new Error('Firestore 空間不足，無法還原')
  const total = [...selected.photos.values()].reduce((sum, group) => sum + group.length, 0)
  let processed = 0
  progress(processed, total)
  for (const [placeId, group] of selected.photos) {
    const place = doc(parent, 'places', placeId)
    const target = photosAt(place)
    if (!navigator.onLine) throw new Error(offlineHint)
    const skipped: SkippedPhoto[] = await observeResult('寫入', target.path, runTransaction(parent.firestore, async transaction => {
      const [trip, currentPlace] = await Promise.all([transaction.get(parent), transaction.get(place)])
      if (trip.get('ownerUid') !== uid || trip.get('status') !== 'active' || !trip.get('photosPurged')) {
        throw new Error('請確認行程已取消封存，且照片已移出。')
      }
      if (!currentPlace.exists()) return group.map(({ entry }) => ({ entry, reason: '地點不存在' }))
      const existing = (await serverDocuments(target, target.path)).docs
      const existingIds = new Set(existing.map(row => row.id))
      const next = group.filter(photo => !existingIds.has(photo.entry.photoId))
      const room = Math.max(0, photoLimit - existingIds.size)
      const accepted = next.slice(0, room)
      // A retry reuses the same document IDs and leaves photos already restored untouched.
      for (const { entry, data } of accepted) {
        const { caption, width, height, order, photoId } = entry
        transaction.set(doc(target, photoId), {
          data: Bytes.fromUint8Array(data), caption, width, height, order,
          createdBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        })
      }
      if (accepted.length) transaction.update(parent, { updatedAt: serverTimestamp() })
      return next.slice(room).map(({ entry }) => ({ entry, reason: '同一地點最多 5 張照片' }))
    }), '從 zip 還原照片')
    selected.skipped.push(...skipped)
    progress(processed += group.length, total)
  }
  await observeResult('寫入', parent.path, runTransaction(parent.firestore, async transaction => {
    const trip = await transaction.get(parent)
    if (trip.get('ownerUid') !== uid || trip.get('status') !== 'active') throw new Error('請確認行程已取消封存。')
    if (trip.get('photosPurged')) transaction.update(parent, { photosPurged: false, updatedAt: serverTimestamp() })
  }), '從 zip 還原照片')
  return selected.skipped
}
