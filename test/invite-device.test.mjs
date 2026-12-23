import assert from 'node:assert/strict'
import test from 'node:test'
import { isAppleMobile } from '../src/trips/invite.ts'

test('invitation device detection includes iPad desktop UA and excludes Android and Mac', () => {
  for (const device of ['iPhone', 'iPad', 'iPod']) assert.ok(isAppleMobile('Mozilla/5.0 (' + device + ')', 1))
  assert.equal(isAppleMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 5), true)
  assert.equal(isAppleMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 1), false)
  assert.equal(isAppleMobile('Mozilla/5.0 (Linux; Android 15)', 5), false)
  assert.equal(isAppleMobile('Mozilla/5.0 (Windows NT 10.0)', 0), false)
})
