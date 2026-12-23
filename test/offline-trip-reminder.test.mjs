import assert from 'node:assert/strict'
import test from 'node:test'
import { offlineTripReminder } from '../src/offline/trip-reminder.ts'
import { mapFile } from '../src/offline/regions.ts'

const today = '2026-12-24'
const region = { file: mapFile('moon-orchard'), builtAt: '2026-12-01T00:00:00Z' }
const trip = { status: 'active', startDate: '2027-01-28', offlineRegions: [region] }
const saved = new Map([[region.file, region]])
const newVersion = [{ ...region, builtAt: '2026-12-21T00:00:00Z' }]
const ready = { completedAt: 1, missingMaps: 0 }

test('offline reminders cover device dates 35 days before departure through departure day', () => {
  for (const [startDate, expected] of [
    ['2027-01-29', undefined], ['2027-01-28', '還沒準備離線'], [today, '還沒準備離線'],
    ['2026-12-23', undefined], [null, undefined],
  ]) {
    assert.equal(offlineTripReminder({ ...trip, startDate }, today, true, {}, saved, []), expected)
  }
  assert.equal(offlineTripReminder({ ...trip, status: 'archived' }, today, true, {}, saved, []), undefined)
})

test('incomplete preparation takes priority and missing coverage only applies to the owner', () => {
  assert.equal(offlineTripReminder(trip, today, true, {}, saved, newVersion), '還沒準備離線')
  assert.equal(offlineTripReminder(trip, today, true, ready, new Map(), newVersion), '還沒準備離線')
  assert.equal(offlineTripReminder(trip, today, true, { ...ready, missingMaps: 1 }, saved, newVersion), '還沒準備離線')
  assert.equal(offlineTripReminder(trip, today, false, { ...ready, missingMaps: 1 }, saved, newVersion), '地圖有新版本')
  assert.equal(offlineTripReminder(trip, today, true, ready, saved, newVersion), '地圖有新版本')
  assert.equal(offlineTripReminder(trip, today, true, ready, saved, [region]), undefined)
  assert.equal(offlineTripReminder(trip, today, true, ready, saved, []), undefined)
})
