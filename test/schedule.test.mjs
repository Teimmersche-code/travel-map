import assert from 'node:assert/strict'
import test from 'node:test'
import { dayLabel, duplicateDates, occupants, sortedDays } from '../src/days/schedule.ts'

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
