import assert from 'node:assert/strict'
import test from 'node:test'
import { dateIsSelectable, isTripDate } from '../src/ui/calendar-dates.ts'

test('the return and checkout dates cannot precede their start date', () => {
  const range = { min: '2027-04-30' }
  assert.equal(dateIsSelectable('2027-04-29', range), false)
  assert.equal(dateIsSelectable('2027-04-30', range), true)
  assert.equal(dateIsSelectable('2027-05-01', range), true)
  assert.equal(dateIsSelectable('2027-05-01', { max: '2027-04-30' }), false)
})

test('an unset date is allowed for both endpoints', () => {
  assert.equal(dateIsSelectable(null, { min: '2027-04-30' }), true)
  assert.equal(dateIsSelectable(null, { max: '2027-04-30' }), true)
})

test('lodging calendars highlight exactly the complete trip range', () => {
  const start = '2027-04-30'
  const end = '2027-05-03'
  assert.deepEqual(['2027-04-29', start, '2027-05-01', end, '2027-05-04']
    .map(date => isTripDate(date, start, end)), [false, true, true, true, false])
  assert.equal(isTripDate(start, start, null), false)
  assert.equal(isTripDate(end, null, end), false)
})
