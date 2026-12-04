import assert from 'node:assert/strict'
import test from 'node:test'
import { Bytes, GeoPoint, Timestamp, vector } from 'firebase/firestore'
import { queuePlaceDeletes } from '../src/firebase/cascade.ts'
import { estimateDeletionBytes, placeDeleteByteLimit, PlaceTooLargeToDelete } from '../src/firebase/delete-size.ts'

test('counts document names, actual photo bytes, multibyte strings and nested route segments', () => {
  const documents = [
    { path: 'trips/t/places/p', data: { name: '星港' } },
    { path: 'trips/t/places/p/photos/pic', data: {
      data: Bytes.fromUint8Array(new Uint8Array(900_000)), width: 1280, createdAt: new Timestamp(1, 0), caption: '入口',
    } },
    { path: 'trips/t/legs/l', data: { draftPolyline: '??' } },
    { path: 'trips/t/legOptions/o', data: { segments: [{ polyline: '????', toName: '月🌙', stops: null }] } },
  ]
  assert.deepEqual(documents.map(document => estimateDeletionBytes([document])), [77, 900_128, 80, 146])
  assert.equal(estimateDeletionBytes(documents), 900_431)
})

test('counts Firestore scalar and container values, including map overhead and UTF-8 keys', () => {
  const document = { path: 'trips/星', data: { 值: [true, 0.25, new GeoPoint(0, 0), vector([1, 2]), {}] } }
  assert.equal(estimateDeletionBytes([document]), 16 + 6 + 4 + 32 + 4 + 1 + 8 + 16 + 16 + 32)
})

function snapshotsOfSize(total) {
  const snapshots = Array.from({ length: 10 }, (_, i) => ({
    ref: { path: `trips/t/legOptions/${i}` }, data: () => ({}),
  }))
  const overhead = estimateDeletionBytes(snapshots.map(snapshot => ({ path: snapshot.ref.path, data: { payload: '' } })))
  const payloadSize = Math.floor((total - overhead) / snapshots.length)
  snapshots.forEach((snapshot, i) => {
    snapshot.data = () => ({ payload: 'a'.repeat(payloadSize + (i === 0 ? (total - overhead) % snapshots.length : 0)) })
  })
  return snapshots
}

for (const total of [7_999_999, 8_000_000, 8_000_001]) {
  test(`queues all or zero deletion writes at ${total.toLocaleString('en-US')} bytes`, () => {
    const snapshots = snapshotsOfSize(total)
    const calls = []
    const transaction = { delete: ref => calls.push(ref) }
    if (total > placeDeleteByteLimit) {
      assert.throws(() => queuePlaceDeletes(transaction, snapshots), error =>
        error instanceof PlaceTooLargeToDelete && error.estimatedBytes === total)
      assert.deepEqual(calls, [])
    } else {
      queuePlaceDeletes(transaction, snapshots)
      assert.deepEqual(calls, snapshots.map(snapshot => snapshot.ref))
    }
  })
}
