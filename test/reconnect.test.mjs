import assert from 'node:assert/strict'
import test from 'node:test'
import { createReconnect, retryDelay } from '../src/firebase/reconnect.ts'

test('an offline event during attestation keeps queued writes offline until the next valid reconnect', async () => {
  const calls = []
  let online = true
  let unlock
  const reconnect = createReconnect({
    online: () => online,
    pause: async () => { calls.push('pause') },
    token: () => new Promise(resolve => { calls.push('token'); unlock = resolve }),
    resume: async () => { calls.push('resume') },
    ready: () => calls.push('ready'),
    failed: assert.fail,
  })
  const first = reconnect()
  await Promise.resolve()
  online = false
  await reconnect()
  unlock()
  await first
  assert.deepEqual(calls, ['pause', 'token', 'pause'])
  online = true
  const second = reconnect()
  await Promise.resolve()
  unlock()
  await second
  assert.deepEqual(calls.slice(3), ['pause', 'token', 'resume', 'ready'])
})

test('a failed token check retries with backoff before Firestore can resume', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const calls = []
  let valid = false
  const ready = Promise.withResolvers()
  const reconnect = createReconnect({
    online: () => true,
    pause: async () => { calls.push('pause') },
    token: async () => { calls.push('token'); if (!valid) throw Error('refresh failed') },
    resume: async () => { calls.push('resume') },
    ready: ready.resolve,
    failed: () => calls.push('failed'),
  })
  await reconnect()
  assert.deepEqual(calls, ['pause', 'token', 'failed'])
  valid = true
  t.mock.timers.tick(2000)
  await ready.promise
  assert.deepEqual(calls.slice(3), ['pause', 'token', 'resume'])
  assert.deepEqual([0, 1, 2, 3, 4, 20].map(retryDelay), [2000, 5000, 15000, 30000, 60000, 60000])
})
