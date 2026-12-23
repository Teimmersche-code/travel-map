import assert from 'node:assert/strict'
import test from 'node:test'
import { inviteMembership } from '../src/trips/invite-membership.ts'

const online = { signedIn: true, fromServer: false, listed: false, offline: false, timedOut: false, submitting: false }

test('an identified companion waits for the server even with cached membership', () => {
  assert.equal(inviteMembership(online), 'checking')
  assert.equal(inviteMembership({ ...online, listed: true }), 'checking')
})

test('server membership supersedes an expired wait or offline fallback', () => {
  assert.equal(inviteMembership({ ...online, fromServer: true }), 'form')
  assert.equal(inviteMembership({ ...online, fromServer: true, timedOut: true, listed: true }), 'member')
  assert.equal(inviteMembership({ ...online, fromServer: true, offline: true }), 'form')
})

test('offline and timed-out checks use the cached result', () => {
  for (const fallback of [{ offline: true }, { timedOut: true }]) {
    assert.equal(inviteMembership({ ...online, ...fallback }), 'form')
    assert.equal(inviteMembership({ ...online, ...fallback, listed: true }), 'member')
  }
})

test('an unsigned or submitting companion keeps the existing join flow', () => {
  assert.equal(inviteMembership({ ...online, signedIn: false, listed: true }), 'form')
  assert.equal(inviteMembership({ ...online, submitting: true }), 'form')
  assert.equal(inviteMembership({ ...online, submitting: true, fromServer: true, listed: true }), 'form')
})
