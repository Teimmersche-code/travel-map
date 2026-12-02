import assert from 'node:assert/strict'
import test from 'node:test'
import { isValidSegments } from '../src/legs/segments.ts'

const walk = {
  mode: 'walk', line: null, headsign: null, fromName: null, toName: null, platform: null,
  stops: null, durationMin: null, distanceM: null, polyline: '?',
}

test('accepts one nullable segment and sixteen fully populated segments at the field limits', () => {
  assert.equal(isValidSegments([walk]), true)
  const modes = ['walk', 'train', 'metro', 'tram', 'bus', 'other']
  const segments = Array.from({ length: 16 }, (_, i) => ({
    mode: modes[i % modes.length], line: '🚆'.repeat(50), headsign: '月'.repeat(200),
    fromName: '月'.repeat(200), toName: '月'.repeat(200), platform: '月'.repeat(20),
    stops: 0, durationMin: 1.5, distanceM: 0, polyline: '?'.repeat(20000),
  }))
  assert.equal(isValidSegments(segments), true)
})

test('rejects invalid counts, non-list input, missing entries and malformed segment records', () => {
  for (const segments of [null, {}, 'walk', [], Array(17).fill(walk), Array(1),
    [null], [[]], [42], [walk, undefined], [{ ...walk, extra: true }]]) {
    assert.equal(isValidSegments(segments), false)
  }
  for (const field of Object.keys(walk)) {
    const partial = { ...walk }
    delete partial[field]
    assert.equal(isValidSegments([partial]), false, field)
    assert.equal(isValidSegments([{ ...partial, unexpected: null }]), false, field)
  }
  assert.equal(isValidSegments([...Array(15).fill(walk), { ...walk, mode: 'ferry' }]), false)
})

test('enforces the mode, nullable text lengths, and nonempty polyline length', () => {
  for (const mode of ['WALK', 'car', null, 1]) {
    assert.equal(isValidSegments([{ ...walk, mode }]), false)
  }
  for (const [field, limit] of Object.entries({ line: 50, headsign: 200, fromName: 200, toName: 200, platform: 20 })) {
    assert.equal(isValidSegments([{ ...walk, [field]: '' }]), true, field)
    for (const value of ['🚆'.repeat(limit + 1), 1, undefined]) {
      assert.equal(isValidSegments([{ ...walk, [field]: value }]), false, field)
    }
  }
  for (const polyline of ['', '?'.repeat(20001), null, 1, ['?']]) {
    assert.equal(isValidSegments([{ ...walk, polyline }]), false)
  }
})

test('accepts only null or finite nonnegative numbers for stops, duration, and distance', () => {
  for (const field of ['stops', 'durationMin', 'distanceM']) {
    for (const value of [-1, '1', false, NaN, Infinity, undefined]) {
      assert.equal(isValidSegments([{ ...walk, [field]: value }]), false, field)
    }
  }
})
