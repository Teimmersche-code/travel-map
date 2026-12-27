import {
  doc, getCountFromServer, getDocFromServer, getDocsFromCache, getDocsFromServer, query, Timestamp, where,
  type CollectionReference, type QueryDocumentSnapshot,
} from 'firebase/firestore'
import { confirmedPhotoIds, latestConfirmedPhoto, needsFullPhotoRefresh, photoQueryPlan } from './sync-plan.ts'

export function photoVersion(doc: QueryDocumentSnapshot) {
  const pending = doc.metadata.hasPendingWrites
  const updatedAt = doc.get('updatedAt')
  return {
    id: doc.id, updatedAt: updatedAt instanceof Timestamp ? updatedAt : undefined, pending,
    existsOnServer: !pending || doc.get('createdAt', { serverTimestamps: 'previous' }) instanceof Timestamp,
  }
}

export function newerPhotos(collection: CollectionReference, since: Timestamp) {
  return query(collection, where('updatedAt', '>', since))
}

export async function readPhotosForDeletion(collection: CollectionReference) {
  const { ids, serverCount } = await synchronizePhotos(collection, { online: true })
  // A local pending delete may hide a photo that is still counted by the server.
  if (ids.length !== serverCount) throw new Error('Photo count changed during deletion')
  const cached = new Map((await getDocsFromCache(collection)).docs.map(snapshot => [snapshot.id, snapshot]))
  return Promise.all(ids.map(async id => {
    const snapshot = cached.get(id) ?? await getDocFromServer(doc(collection, id))
    if (!snapshot.exists()) throw new Error('Photo changed during deletion')
    return snapshot
  }))
}

export async function synchronizePhotos(collection: CollectionReference, {
  online, signal, received, counted,
}: { online: boolean; signal?: AbortSignal; received?: (count: number) => void; counted?: (count: number) => void }) {
  signal?.throwIfAborted()
  const cached = await getDocsFromCache(collection)
  const versions = cached.docs.map(photoVersion)
  const plan = photoQueryPlan(online, versions)
  if (plan.kind === 'offline') return { ids: cached.docs.map(doc => doc.id), since: latestConfirmedPhoto(versions) }
  signal?.throwIfAborted()

  const incoming = await getDocsFromServer(plan.kind === 'delta' ? newerPhotos(collection, plan.since) : collection)
  signal?.throwIfAborted()
  const incomingVersions = incoming.docs.map(photoVersion)
  received?.(incomingVersions.filter(doc => !doc.pending).length)
  signal?.throwIfAborted()
  const count = (await getCountFromServer(collection)).data().count
  signal?.throwIfAborted()
  counted?.(count)

  if (plan.kind === 'delta' && !needsFullPhotoRefresh(versions, incomingVersions, count)) {
    const combined = versions.concat(incomingVersions)
    return { ids: Array.from(new Set(confirmedPhotoIds(combined))), since: latestConfirmedPhoto(combined), serverCount: count }
  }

  const full = plan.kind === 'delta' || needsFullPhotoRefresh([], incomingVersions, count)
    ? await getDocsFromServer(collection) : incoming
  signal?.throwIfAborted()
  const fullVersions = full.docs.map(photoVersion)
  if (full !== incoming) received?.(fullVersions.filter(doc => !doc.pending).length)
  const visibleIds = new Set(full.docs.map(doc => doc.id))
  signal?.throwIfAborted()
  // A fresh query can omit a deleted document without invalidating it in IndexedDB.
  // Read only the missing cached IDs by reference to cache Firestore's deletion markers.
  await Promise.all(cached.docs.filter(doc => !visibleIds.has(doc.id)).map(async doc => {
    const current = await getDocFromServer(doc.ref)
    signal?.throwIfAborted()
    if (current.exists() && !current.metadata.hasPendingWrites) received?.(1)
  }))
  signal?.throwIfAborted()
  const ids = confirmedPhotoIds(fullVersions)
  if (ids.length !== count) counted?.(ids.length)
  return { ids, since: latestConfirmedPhoto(fullVersions), serverCount: count }
}
