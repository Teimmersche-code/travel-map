import assert from 'node:assert/strict'
import { test } from 'node:test'
import { profileCopyChanges } from '../src/trips/profile-copy.ts'

const trip = {
  status: 'active', memberUids: ['me', 'guest'],
  memberNames: { me: '星旅人', guest: '月旅人' }, memberAvatars: { me: 'p03', guest: 'p05' },
}
const profile = { name: '星旅人', avatar: 'p03' }

test('only active memberships with a personal profile and a difference need a write', () => {
  assert.equal(profileCopyChanges('me', trip, profile), undefined)
  assert.equal(profileCopyChanges('me', trip, null), undefined)
  assert.equal(profileCopyChanges('me', { ...trip, status: 'archived' }, { name: '新名字' }), undefined)
  assert.equal(profileCopyChanges('other', trip, profile), undefined)
})

test('copy changes only include differing fields, preserving unchosen and legacy avatars', () => {
  assert.deepEqual(profileCopyChanges('me', trip, { name: '新名字' }), { name: '新名字' })
  assert.deepEqual(profileCopyChanges('me', trip, { ...profile, avatar: 'p09' }), { avatar: 'p09' })
  assert.deepEqual(profileCopyChanges('me', { ...trip, memberAvatars: undefined }, profile), { avatar: 'p03' })
  assert.deepEqual(profileCopyChanges('me', trip, { name: '新名字', avatar: 'p09' }), { name: '新名字', avatar: 'p09' })
  assert.equal(profileCopyChanges('me', { ...trip, memberAvatars: { me: 'p03-c2' } }, { name: '星旅人' }), undefined)
})
