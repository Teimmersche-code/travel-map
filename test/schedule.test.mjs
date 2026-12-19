import assert from 'node:assert/strict'
import test from 'node:test'
import { dayLabel, defaultDayDate, duplicateDates, occupants, planDayDate, sortedDays } from '../src/days/schedule.ts'

const day = (id, date, order) => ({ id, date, order, title: id, color: '#336699' })

test('reports every repeated date, keeps both days and ignores unscheduled entries', () => {
  const days = [day('乙', null, 5), day('丙', '2027-03-11', 1), day('甲', null, 0),
    day('丁', '2027-03-11', 2), day('戊', '2027-03-09', 4)]
  assert.deepEqual([...duplicateDates(days)], ['2027-03-11'])
  assert.deepEqual(sortedDays(days).map(item => item.title), ['戊', '丙', '丁', '甲', '乙'])
  assert.deepEqual(occupants(days, '2027-03-11', '丙').map(item => item.id), ['丁'])
  assert.deepEqual(occupants(days, null), [])
  assert.equal(dayLabel(days[1]), '3/11（四）丙')
})

test('new days use the latest assigned date plus one, even beyond the trip start', () => {
  const days = [day('甲', '2027-12-31', 0), day('乙', null, 1), day('丙', '2027-12-29', 2)]
  assert.equal(defaultDayDate(days, '2027-12-25'), '2028-01-01')
})

test('new days use the trip start when no day has a date', () => {
  assert.equal(defaultDayDate([day('甲', null, 0)], '2027-05-08'), '2027-05-08')
})

test('new days stay unscheduled when neither the trip nor its days have a date', () => {
  assert.equal(defaultDayDate([day('甲', null, 0)], null), null)
})

test('choosing an occupied date swaps two scheduled days', () => {
  const first = day('甲', '2027-05-08', 0)
  const second = day('乙', '2027-05-09', 1)
  assert.deepEqual(planDayDate([first, second], second.date, first),
    { blocked: false, displaced: { day: second, date: first.date } })
  assert.deepEqual(planDayDate([first, second], first.date, first), { blocked: false })
})

test('choosing an occupied date on a new or unscheduled day unschedules its occupant', () => {
  const first = day('甲', null, 0)
  const second = day('乙', '2027-05-09', 1)
  const expected = { blocked: false, displaced: { day: second, date: null } }
  assert.deepEqual(planDayDate([first, second], second.date), expected)
  assert.deepEqual(planDayDate([first, second], second.date, first), expected)
})

test('does not introduce another duplicate while repairing dates assigned offline', () => {
  const first = day('甲', '2027-05-08', 0)
  const other = day('乙', first.date, 1)
  const last = day('丙', '2027-05-09', 2)
  assert.deepEqual(planDayDate([first, other, last], last.date, first), { blocked: true })
  assert.deepEqual(planDayDate([first, other, last], first.date, last), { blocked: true })
  assert.deepEqual(planDayDate([first, other, last], null, first), { blocked: false })
})
