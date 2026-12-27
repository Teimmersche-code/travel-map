import { Bytes, collection, collectionGroup, getCountFromServer, getDocsFromCache, query, where } from 'firebase/firestore'
import { trips } from '../trips/data'
import { serverDocuments } from '../trips/server-data'
import { db } from './client'
import { estimateDeletionBytes } from './delete-size'
import { observeResult } from './operations'
import { summarizeUsage, type UsageInput } from './usage-estimate'

export async function countPhotos(target: ReturnType<typeof collection>) {
  return (await observeResult('讀取', target.path, getCountFromServer(target))).data().count
}

export async function estimateUsage(uid: string, signal?: AbortSignal) {
  const owned = await serverDocuments(query(trips, where('memberUids', 'array-contains', uid)), trips.path)
  signal?.throwIfAborted()
  const cached = await getDocsFromCache(collectionGroup(db, 'photos'))
  const sample = { count: 0, bytes: 0 }
  for (const photo of cached.docs) {
    const data = photo.get('data')
    if (data instanceof Bytes && !photo.metadata.hasPendingWrites) {
      sample.count++
      sample.bytes += data.toUint8Array().byteLength
    }
  }
  const input: UsageInput[] = []
  for (const trip of owned.docs) {
    signal?.throwIfAborted()
    if (trip.get('ownerUid') !== uid) continue
    const [places, ...groups] = await Promise.all(['places', 'days', 'legs', 'legOptions', 'invites'].map(kind => {
      const target = collection(trip.ref, kind)
      return serverDocuments(target, target.path)
    }))
    let photos = 0
    for (const place of places.docs) {
      signal?.throwIfAborted()
      photos += await countPhotos(collection(place.ref, 'photos'))
    }
    const documents = [trip, ...places.docs, ...groups.flatMap(group => group.docs)]
    input.push({
      id: trip.id, name: trip.get('name'), photos,
      documentBytes: estimateDeletionBytes(documents.map(row => ({ path: row.ref.path, data: row.data() }))),
    })
  }
  return summarizeUsage(input, sample)
}
