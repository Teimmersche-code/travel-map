import assert from 'node:assert/strict'
import test from 'node:test'
import { dismissTip, readSeenTips } from '../src/trips/tips.ts'

test('one-time tips remember dismissals and ignore invalid stored values', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const values = new Map()
  const key = 'travel-map:tips-seen'
  const storage = { getItem: key => values.get(key), setItem: values.set.bind(values) }
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
  t.after(() => original ? Object.defineProperty(globalThis, 'localStorage', original) : Reflect.deleteProperty(globalThis, 'localStorage'))

  assert.deepEqual(readSeenTips(), new Set())
  const seen = dismissTip(readSeenTips(), 'companion')
  assert.equal(values.get(key), '["companion"]')
  assert.deepEqual(dismissTip(seen, 'edit'), new Set(['companion', 'edit']))
  assert.deepEqual(readSeenTips(), new Set(['companion', 'edit']))
  values.set(key, '["connection", "connection", 7, "missing", "toString"]')
  assert.deepEqual(readSeenTips(), new Set(['connection']))
  values.set(key, '{broken')
  assert.deepEqual(readSeenTips(), new Set())
  storage.getItem = storage.setItem = () => { throw new Error('storage blocked') }
  assert.deepEqual(readSeenTips(), new Set())
  assert.deepEqual(dismissTip(new Set(), 'connection'), new Set(['connection']))
})
