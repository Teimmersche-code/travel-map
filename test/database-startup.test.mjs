import assert from 'node:assert/strict'
import test from 'node:test'
import { createDatabaseStartup } from '../src/firebase/database-startup.ts'

test('the first local database operation shows a warning at ten seconds and clears it when complete', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const startup = createDatabaseStartup()
  const changes = []
  const stop = startup.subscribe(() => changes.push(startup.getStalled()))
  const opening = Promise.withResolvers()
  const running = startup.watch(() => opening.promise)
  t.mock.timers.tick(9999)
  assert.equal(startup.getStalled(), false)
  t.mock.timers.tick(1)
  assert.equal(startup.getStalled(), true)
  opening.resolve()
  await running
  assert.equal(startup.getStalled(), false)
  stop()
  assert.deepEqual(changes, [true, false])
})

test('a fast first operation and later reconnects never show the startup warning', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const startup = createDatabaseStartup()
  const changed = t.mock.fn()
  startup.subscribe(changed)
  await startup.watch(async () => {})
  const reconnecting = startup.watch(() => new Promise(() => {}))
  t.mock.timers.tick(30_000)
  assert.ok(reconnecting instanceof Promise)
  assert.equal(startup.getStalled(), false)
  assert.equal(changed.mock.callCount(), 0)
})

test('a finished operation clears the warning even when it rejects', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const startup = createDatabaseStartup()
  const opening = Promise.withResolvers()
  const running = startup.watch(() => opening.promise)
  t.mock.timers.tick(10_000)
  opening.reject(new Error('open failed'))
  await assert.rejects(running, /open failed/)
  assert.equal(startup.getStalled(), false)
})
