import assert from 'node:assert/strict'
import test from 'node:test'
import { allTimezones, countryTimezones, distinctTimezones, timezoneDifference } from '../src/ui/timezone.ts'

test('formats matching offsets, fractional offsets, and the first change on a trip', () => {
  assert.equal(timezoneDifference('Asia/Taipei', '2027-03-20'), '與台灣相同')
  assert.equal(timezoneDifference('Asia/Kolkata', '2027-03-20'), '比台灣慢 2 小時 30 分')
  assert.equal(timezoneDifference('Europe/Vienna', '2027-03-20', '2027-04-02'), '比台灣慢 7 小時（3/28 起慢 6 小時）')
})

test('groups by the Chinese name and treats the two Intl APIs independently', () => {
  assert.deepEqual(distinctTimezones(['Europe/Vienna', 'Europe/Berlin']), ['Europe/Vienna'])
  const { supportedValuesOf, Locale } = Intl
  try {
    Intl.supportedValuesOf = undefined
    assert.equal(allTimezones(), undefined)
    assert.deepEqual(countryTimezones('AT'), ['Europe/Vienna'])
    Intl.Locale = undefined
    assert.deepEqual(countryTimezones('AT'), [])
  } finally {
    Intl.supportedValuesOf = supportedValuesOf
    Intl.Locale = Locale
  }
})
