import assert from 'node:assert/strict'
import test from 'node:test'
import { Timestamp } from 'firebase/firestore'
import { appendPhotoOrders, photoOrderChanges } from '../src/photos/order.ts'
import { needsFullPhotoRefresh, photoQueryPlan } from '../src/photos/sync-plan.ts'

const t1 = new Timestamp(1, 1_000)
const t2 = new Timestamp(1, 2_000)
const t3 = new Timestamp(1, 3_000)
const photo = (id, updatedAt = t1, pending = false, existsOnServer = true) => ({ id, updatedAt, pending, existsOnServer })

test('offline skips both queries and an empty, pending-only, or unversioned cache requires a full read', () => {
  assert.deepEqual(photoQueryPlan(false, [photo('a')]), { kind: 'offline' })
  assert.deepEqual(photoQueryPlan(true, []), { kind: 'full' })
  assert.deepEqual(photoQueryPlan(true, [photo('a', t1, true, false)]), { kind: 'full' })
  assert.deepEqual(photoQueryPlan(true, [photo('a'), { ...photo('b'), updatedAt: undefined }]), { kind: 'full' })
})

test('the delta cursor uses the exact latest confirmed server timestamp', () => {
  assert.deepEqual(photoQueryPlan(true, [photo('a', t1), photo('b', t3, true), photo('c', t2)]), { kind: 'delta', since: t2 })
})

test('unchanged, newly added, and updated photos reconcile without downloading the whole place', () => {
  const cached = [photo('a'), photo('b')]
  assert.equal(needsFullPhotoRefresh(cached, [], 2), false)
  assert.equal(needsFullPhotoRefresh(cached, [photo('c', t2)], 3), false)
  assert.equal(needsFullPhotoRefresh(cached, [photo('b', t2)], 2), false)
})

test('a deletion triggers a full read even if another photo was added at the same time', () => {
  const cached = [photo('a'), photo('b')]
  assert.equal(needsFullPhotoRefresh(cached, [], 1), true)
  assert.equal(needsFullPhotoRefresh(cached, [photo('c', t2)], 2), true)
  assert.equal(needsFullPhotoRefresh(cached, [], 3), true)
})

test('pending edits count once and pending creates count only after server confirmation', () => {
  const cached = [photo('a', t1, true), photo('local', t2, true, false)]
  assert.equal(needsFullPhotoRefresh(cached, [photo('a', t2)], 1), false)
  assert.equal(needsFullPhotoRefresh(cached, [photo('local', t3)], 2), false)
})

test('appends after the maximum order and compacts only when new orders would exceed four', () => {
  const rows = [{ id: 'a', order: 0 }, { id: 'b', order: 2 }]
  assert.deepEqual(appendPhotoOrders(rows, 2), { changes: [], orders: [3, 4] })
  assert.deepEqual(appendPhotoOrders(rows, 3), { changes: [{ id: 'b', order: 1 }], orders: [2, 3, 4] })
  assert.deepEqual(appendPhotoOrders([], 2), { changes: [], orders: [0, 1] })
  assert.throws(() => appendPhotoOrders(rows, 4), /最多/)
})

test('reorder writes only photos whose order changed', () => {
  assert.deepEqual(photoOrderChanges([{ id: 'b', order: 1 }, { id: 'a', order: 0 }, { id: 'c', order: 2 }]),
    [{ id: 'b', order: 0 }, { id: 'a', order: 1 }])
})
