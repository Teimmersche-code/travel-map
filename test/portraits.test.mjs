import assert from 'node:assert/strict'
import test from 'node:test'
import { chosenPortrait, defaultAvatar, portraits, tripAvatars } from '../src/trips/portraits.ts'

test('the catalog resolves legacy codes and treats unfamiliar or invalid codes as unselected', () => {
  assert.equal(portraits.length, 12)
  assert.equal(chosenPortrait('p03').name, '熊・漁夫帽')
  assert.equal(chosenPortrait('p03-c2'), chosenPortrait('p03'))
  for (const code of ['p13', 'p100', 'p1', 'p03-cX', undefined]) assert.equal(chosenPortrait(code), undefined)
})

test('automatic avatars avoid chosen roles and earlier assignments while allowing duplicate choices', () => {
  const ids = ['fixture-a', 'fixture-b', 'fixture-c', 'fixture-d']
  const occupied = defaultAvatar(ids[0]).code
  const trip = { memberUids: ids, memberAvatars: { [ids[1]]: occupied, [ids[2]]: occupied, [ids[3]]: 'p13' } }
  const assigned = tripAvatars(trip)
  assert.equal(assigned.get(ids[1]).code, occupied)
  assert.equal(assigned.get(ids[2]).code, occupied)
  assert.equal(new Set([...assigned.values()]).size, 3)
  assert.deepEqual(tripAvatars(trip), assigned)
  assert.equal(defaultAvatar(ids[0], new Set(portraits.map(({ code }) => code))).code, occupied)
})
