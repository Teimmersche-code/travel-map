import {
  Bytes, collection, deleteDoc, doc, getDocsFromCache, onSnapshot, serverTimestamp, Timestamp, updateDoc, writeBatch,
  type CollectionReference, type QuerySnapshot,
} from 'firebase/firestore'
import { auth, db, onNetworkReady } from '../firebase/client'
import { recordFailure, recordPhotoDownload, recordPhotoUpload } from '../firebase/diagnostics'
import { observeResult } from '../firebase/operations'
import { retryDelay } from '../firebase/reconnect'
import { watchQuery } from '../firebase/subscriptions'
import type { Photo } from '../model'
import { markTripChildCreated } from '../trips/data'
import { newerPhotos, photoVersion, synchronizePhotos } from './cache'
import { appendPhotoOrders, photoOrderChanges } from './order'
import { type ProcessedPhoto } from './process'
import { compareTimestamps, latestConfirmedPhoto } from './sync-plan'
import { isLeavingPage } from '../navigation'

export type PhotoEntry = Photo & { id: string; pending: boolean }
const writing = new Map<string, number>()
const pendingListeners = new Set<() => void>()
let pendingPaths: ReadonlySet<string> = new Set()

export const getPendingPhotoPaths = () => pendingPaths
export function subscribePendingPhotoPaths(listener: () => void) {
  pendingListeners.add(listener)
  return () => { pendingListeners.delete(listener) }
}

function updatePendingPaths(paths: string[], delta: number) {
  for (const path of paths) {
    const count = (writing.get(path) ?? 0) + delta
    if (count) writing.set(path, count)
    else writing.delete(path)
  }
  pendingPaths = new Set(writing.keys())
  pendingListeners.forEach(listener => listener())
}

function observePhotoWrite(ref: CollectionReference, ids: string[], operation: Promise<void>, label: string) {
  const paths = ids.map(id => `${ref.path}/${id}`)
  const userPaths = paths.map(path => `${auth.currentUser?.uid}/${path}`)
  updatePendingPaths(userPaths, 1)
  return observeResult('寫入', paths.length === 1 ? paths[0] : ref.path, operation, label)
    .finally(() => updatePendingPaths(userPaths, -1))
}

export function photosRef(tripId: string, placeId: string) {
  return collection(db, 'trips', tripId, 'places', placeId, 'photos')
}

function sortedPhotos(snapshot: QuerySnapshot) {
  return snapshot.docs.map(doc => ({ ...doc.data({ serverTimestamps: 'estimate' }) as Photo, id: doc.id, pending: doc.metadata.hasPendingWrites }))
    .sort((a, b) => a.order - b.order || compareTimestamps(a.createdAt, b.createdAt) || a.id.localeCompare(b.id))
}

export function watchCachedPhotos(ref: CollectionReference, receive: (photos: PhotoEntry[]) => void, failed: (error: unknown) => void) {
  if (isLeavingPage()) return () => {}
  return onSnapshot(ref, { source: 'cache', includeMetadataChanges: true }, snapshot => receive(sortedPhotos(snapshot)), error => {
    if (!isLeavingPage()) failed(error)
  })
}

export function photoDownloadReporter(ref: CollectionReference, ownerDiagnostics: boolean) {
  return ownerDiagnostics ? (count: number) => recordPhotoDownload(ref.parent!.path, count) : undefined
}

export function watchPhotoUpdates(ref: CollectionReference, receive: ((count: number) => void) | undefined, retrying: (value: boolean) => void) {
  const controller = new AbortController()
  let listen: (() => void) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let attempts = 0
  let checking = false

  function watch(since: Timestamp) {
    listen?.()
    listen = watchQuery(newerPhotos(ref, since), ref.path, snapshot => {
      if (snapshot.metadata.fromCache) return
      const versions = snapshot.docs.map(photoVersion)
      const latest = latestConfirmedPhoto(versions)
      if (!latest) return
      receive?.(versions.filter(photo => !photo.pending).length)
      watch(latest)
    }, retrying)
  }

  async function start() {
    clearTimeout(timer)
    if (checking || listen || controller.signal.aborted || !navigator.onLine || isLeavingPage()) return
    checking = true
    try {
      const { since } = await synchronizePhotos(ref, { online: true, received: receive, signal: controller.signal })
      if (!controller.signal.aborted) watch(since ?? Timestamp.fromMillis(0))
    } catch (error) {
      if (controller.signal.aborted || !navigator.onLine || isLeavingPage()) return
      recordFailure('讀取', ref.path, error)
      retrying(true)
      timer = setTimeout(start, retryDelay(attempts++))
    } finally {
      checking = false
    }
  }

  const stopReady = onNetworkReady(() => { void start() })
  void start()
  return () => { controller.abort(); clearTimeout(timer); listen?.(); stopReady() }
}

function photoWriteLabel(place: string, action: string) {
  return `「${place}」${action}`
}

export async function addPhotos(ref: CollectionReference, photos: ProcessedPhoto[], place: string, ownerDiagnostics: boolean, signal?: AbortSignal) {
  const uid = auth.currentUser?.uid
  if (!navigator.onLine) throw new Error('此功能需要網路')
  if (!uid) throw new Error('請先登入再加入照片')
  const current = sortedPhotos(await getDocsFromCache(ref))
  signal?.throwIfAborted()
  if (auth.currentUser?.uid !== uid) throw new Error('請先登入再加入照片')
  const { orders, changes } = appendPhotoOrders(current, photos.length)
  const existingIds = new Set(current.map(photo => photo.id))
  // Concurrent uploads choosing the same slot cannot overwrite its immutable fields.
  const slots = ['0', '1', '2', '3', '4'].filter(id => !existingIds.has(id))
  const batch = writeBatch(ref.firestore)
  markTripChildCreated(batch, ref.parent!.parent.parent!.id)
  for (const { id, order } of changes) batch.update(doc(ref, id), { order, updatedAt: serverTimestamp() })
  photos.forEach(({ data, width, height }, i) => batch.set(doc(ref, slots[i]), {
    data: Bytes.fromUint8Array(data), width, height, order: orders[i], caption: '',
    createdBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }))
  await observePhotoWrite(ref, [...slots.slice(0, photos.length), ...changes.map(change => change.id)], batch.commit(), photoWriteLabel(place, '加入照片'))
  const last = photos.at(-1)!
  if (ownerDiagnostics && !signal?.aborted) recordPhotoUpload(last.data.length, last.width, last.height)
}

export function changePhotoCaption(ref: CollectionReference, id: string, caption: string, place: string) {
  const target = doc(ref, id)
  return observePhotoWrite(ref, [id], updateDoc(target, { caption, updatedAt: serverTimestamp() }), photoWriteLabel(place, '照片說明'))
}

export function reorderPhotos(ref: CollectionReference, photos: PhotoEntry[], place: string) {
  const changes = photoOrderChanges(photos)
  if (!changes.length) return Promise.resolve()
  const batch = writeBatch(ref.firestore)
  for (const { id, order } of changes) batch.update(doc(ref, id), { order, updatedAt: serverTimestamp() })
  return observePhotoWrite(ref, changes.map(change => change.id), batch.commit(), photoWriteLabel(place, '照片順序'))
}

export function removePhoto(ref: CollectionReference, id: string, place: string) {
  if (!navigator.onLine) return Promise.reject(new Error('此功能需要網路'))
  const target = doc(ref, id)
  return observePhotoWrite(ref, [id], deleteDoc(target), photoWriteLabel(place, '刪除照片'))
}
