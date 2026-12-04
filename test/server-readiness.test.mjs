import assert from 'node:assert/strict'
import test from 'node:test'
import { trackServerReadiness, waitForServerSnapshots } from '../src/firebase/server-readiness.ts'

test('waits for every live server-confirmed listener and reuses existing confirmations', async () => {
  const trip = trackServerReadiness('trip')
  const places = trackServerReadiness('places')
  const otherPlaces = trackServerReadiness('places')
  trip(true)
  let resolved = false
  const task = waitForServerSnapshots(['trip', 'places'], new AbortController().signal).then(() => { resolved = true })
  await Promise.resolve()
  assert.equal(resolved, false)
  places(true)
  await task
  otherPlaces(true)
  places(false)
  await waitForServerSnapshots(['trip', 'places'], new AbortController().signal)
  trip(false)
  otherPlaces(false)
})

test('a cancelled preparation stops waiting and never treats a closed listener as ready', async () => {
  const listener = trackServerReadiness('closed-trip')
  listener(true)
  listener(false)
  const controller = new AbortController()
  const waiting = waitForServerSnapshots(['closed-trip'], controller.signal)
  controller.abort(new Error('cancelled'))
  await assert.rejects(waiting, /cancelled/)
})
