import assert from 'node:assert/strict'
import test from 'node:test'
import { replacementMetrics, replacementPrompt } from '../src/legs/route-replacement.ts'

const result = { durationMin: 26, distanceM: 2800 }

for (const [saved, label] of [
  [{ timeSource: 'manual', durationMin: 20, distanceM: null }, '保留手動數值（20 分）'],
  [{ timeSource: 'google', durationMin: 16, distanceM: 1200 }, '保留 Google 數值（16 分 · 1.2 km）'],
]) {
  test(`can keep ${saved.timeSource} metrics or replace them with the query result`, () => {
    assert.deepEqual(replacementPrompt(saved, result), { keep: label, query: '改用查詢結果（26 分 · 2.8 km）' })
    assert.deepEqual({ ...saved, ...replacementMetrics(result, 'keep') }, saved)
    assert.deepEqual({ ...saved, ...replacementMetrics(result, 'query') }, { ...result, timeSource: 'transitous' })
  })
}

test('Transitous values are replaced without a prompt', () => {
  assert.equal(replacementPrompt({ ...result, timeSource: 'transitous' }, result), undefined)
  assert.deepEqual(replacementMetrics({ durationMin: 26, distanceM: null }, 'query'),
    { durationMin: 26, distanceM: null, timeSource: 'transitous' })
})
