import {
  collection, doc, getDocsFromServer, limit, query, runTransaction, where, writeBatch,
  type DocumentReference, type Query, type QueryDocumentSnapshot, type QuerySnapshot, type Transaction,
} from 'firebase/firestore'
import { estimateDeletionBytes, placeDeleteByteLimit, PlaceTooLargeToDelete } from './delete-size.ts'

type ReadChildren = (target: Query, path: string) => Promise<QuerySnapshot>
const tripChildren = ['legOptions', 'legs', 'invites', 'days', 'places']
const batchSize = 100
export const optionBatchSize = 8 // Route segment payloads can approach the document size limit.
export const photoBatchSize = 5

export function queuePlaceDeletes(transaction: Pick<Transaction, 'delete'>, documents: readonly QueryDocumentSnapshot[]) {
  const estimatedBytes = estimateDeletionBytes(documents.map(snapshot => ({
    path: snapshot.ref.path, data: snapshot.data(),
  })))
  if (estimatedBytes > placeDeleteByteLimit) throw new PlaceTooLargeToDelete(estimatedBytes)
  for (const snapshot of documents) transaction.delete(snapshot.ref)
}

export async function deletePlaceCascade(trip: DocumentReference, placeId: string, read: ReadChildren,
  readPhotos: () => Promise<QueryDocumentSnapshot[]>) {
  const place = doc(trip, 'places', placeId)
  const legs = collection(trip, 'legs')
  const options = collection(trip, 'legOptions')
  return runTransaction(trip.firestore, async tx => {
    // App writers advance the trip version atomically when adding a child.
    await tx.get(trip)
    const selected = await tx.get(place)
    if (!selected.exists()) return
    const [photos, from, to] = await Promise.all([
      readPhotos(), read(query(legs, where('fromPlaceId', '==', placeId)), legs.path),
      read(query(legs, where('toPlaceId', '==', placeId)), legs.path),
    ])
    const connected = new Map([...from.docs, ...to.docs].map(leg => [leg.id, leg]))
    const legIds = [...connected.keys()]
    const optionsRead = []
    for (let start = 0; start < legIds.length; start += 30) {
      optionsRead.push(read(query(options, where('legId', 'in', legIds.slice(start, start + 30))), options.path))
    }
    const routeOptions = (await Promise.all(optionsRead)).flatMap(group => group.docs)
    const children = await Promise.all([...routeOptions, ...connected.values(), ...photos].map(async snapshot => {
      // A pending local edit can conceal a larger server value.
      if (!snapshot.metadata.hasPendingWrites) return snapshot
      const confirmed = await tx.get(snapshot.ref)
      if (!confirmed.exists()) throw new Error('Place child changed during deletion')
      return confirmed
    }))
    queuePlaceDeletes(tx, [...children, selected])
  })
}

export async function deleteTripCascade(trip: DocumentReference, uid: string, progress: (deleted: number) => void,
  read: ReadChildren = getDocsFromServer) {
  const refs = tripChildren.map(kind => collection(trip, kind))
  const places = refs.at(-1)!
  let deleted = 0
  const report = (count: number) => progress(deleted += count)
  const verify = async (tx: Transaction) => {
    const parent = await tx.get(trip)
    if (parent.get('ownerUid') !== uid || parent.get('status') !== 'active') {
      throw new Error('只有擁有者可以刪除未封存的行程。')
    }
  }
  await runTransaction(trip.firestore, verify)
  for (;;) {
    for (const target of refs.slice(0, -1)) {
      const pageSize = target.id === 'legOptions' ? optionBatchSize : batchSize
      for (;;) {
        const group = await read(query(target, limit(pageSize)), target.path)
        if (group.empty) break
        const batch = writeBatch(trip.firestore)
        group.docs.forEach(row => batch.delete(row.ref))
        await batch.commit()
        report(group.size)
      }
    }

    for (;;) {
      const count = await runTransaction(trip.firestore, async tx => {
        await verify(tx)
        const [place] = (await read(query(places, limit(1)), places.path)).docs
        if (!place) return 0
        const photos = collection(place.ref, 'photos')
        const group = await read(query(photos, limit(photoBatchSize + 1)), photos.path)
        for (const photo of group.docs.slice(0, photoBatchSize)) tx.delete(photo.ref)
        if (group.size > photoBatchSize) return photoBatchSize
        tx.delete(place.ref)
        return group.size + 1
      })
      if (!count) break
      report(count)
    }

    const finished = await runTransaction(trip.firestore, async tx => {
      await verify(tx)
      const remaining = await Promise.all(refs.map(target => read(query(target, limit(1)), target.path)))
      if (remaining.some(result => !result.empty)) return false
      tx.delete(trip)
      return true
    })
    if (finished) return
  }
}
