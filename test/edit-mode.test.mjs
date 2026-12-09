import assert from 'node:assert/strict'
import test from 'node:test'
import { readEditMode, saveEditMode } from '../src/trips/edit-mode.ts'

test('edit mode defaults to view, remembers the last selection, and tolerates blocked storage', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const values = new Map()
  const storage = { getItem: key => values.get(key), setItem: values.set.bind(values) }
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
  t.after(() => original ? Object.defineProperty(globalThis, 'localStorage', original) : Reflect.deleteProperty(globalThis, 'localStorage'))
  assert.equal(readEditMode(), false)
  saveEditMode(true)
  assert.equal(values.get('travel-map:edit-mode'), 'true')
  assert.equal(readEditMode(), true)
  saveEditMode(false)
  assert.equal(readEditMode(), false)
  storage.getItem = storage.setItem = () => { throw new Error('storage blocked') }
  assert.doesNotThrow(() => saveEditMode(true))
  assert.equal(readEditMode(), false)
})
