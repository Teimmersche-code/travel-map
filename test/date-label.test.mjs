import assert from 'node:assert/strict'
import test from 'node:test'
import { formatDate, formatDateRange } from '../src/ui/date-label.ts'

test('dates are unpadded and weekday is independent of device timezone', () => {
  assert.equal(formatDate('2027-05-08'), '5/8（六）')
  assert.equal(formatDateRange('2027-05-08', '2027-05-12'), '2027 年 5/8（六） ～ 5/12（三）')
})

test('a year is repeated only when a range crosses into another year', () => {
  assert.equal(formatDateRange('2027-12-31', '2028-01-01'), '2027 年 12/31（五） ～ 2028 年 1/1（六）')
  assert.equal(formatDateRange('2027-12-31', '2028-01-01', false), '12/31（五）～ 1/1（六）')
  assert.equal(formatDateRange('2027-05-08', '2027-05-08'), '2027 年 5/8（六）')
})

test('the editing header omits years for single dates and keeps the undated label', () => {
  assert.equal(formatDateRange('2027-05-08', null, false), '5/8（六）')
  assert.equal(formatDateRange(null, '2027-05-08', false), '5/8（六）')
  assert.equal(formatDateRange(null, null, false), '日期未定')
})

test('date ranges support undated trips and a single endpoint', () => {
  assert.equal(formatDateRange(null, null), '日期未定')
  assert.equal(formatDateRange('2027-05-08', null), '2027 年 5/8（六）')
  assert.equal(formatDateRange(null, '2027-05-08'), '2027 年 5/8（六）')
})
