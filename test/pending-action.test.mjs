import assert from 'node:assert/strict'
import test from 'node:test'
import { pendingAction } from '../src/trips/pending-action.ts'

test('warns after 15 seconds and keeps the same operation locked until it finishes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let waiting
  const run = pendingAction(value => { waiting = value })
  const { promise, resolve } = Promise.withResolvers()
  const action = run(() => promise, 'submit')
  t.mock.timers.tick(14_999)
  assert.equal(waiting, undefined)
  t.mock.timers.tick(1)
  assert.equal(waiting, 'submit')
  await run(() => assert.fail('must not submit again'), 'submit')
  assert.equal(waiting, 'submit')
  resolve()
  await action
  assert.equal(waiting, undefined)
  let retried = false
  await run(async () => { retried = true })
  assert.equal(retried, true)
})

test('clears the warning on rejection and cancels the timer on fast completion', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const events = []
  const run = pendingAction(value => events.push(value))
  await run(async () => {}, 'fast')
  t.mock.timers.tick(15_000)
  assert.deepEqual(events.filter(Boolean), [])

  const { promise, reject } = Promise.withResolvers()
  const action = run(() => promise, 'submit')
  t.mock.timers.tick(15_000)
  assert.equal(events.at(-1), 'submit')
  reject(new Error('denied'))
  await assert.rejects(action, /denied/)
  assert.equal(events.at(-1), undefined)
})
