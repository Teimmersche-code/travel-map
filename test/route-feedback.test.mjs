import assert from 'node:assert/strict'
import test from 'node:test'
import { markVariantSaved, rankTransitOptions } from '../src/legs/journeys.ts'
import { blankTap, manualDuration } from '../src/legs/route-sketch.ts'
import { optionMetrics, optionSummary, primaryOption, transportTime } from '../src/legs/route-view.ts'

test('saving a representative and a variant preserves both rows and supports retry after rejection', () => {
  const representative = { durationMin: 12 }
  const alternative = { durationMin: 13 }
  const options = [{ representative, variants: [alternative] }, { representative: { durationMin: 15 }, variants: [] }]
  const leg = { draftKind: 'straight', draftDurationMin: null }
  const before = rankTransitOptions(options, leg)
  const first = markVariantSaved(undefined, representative)
  const both = markVariantSaved(first, alternative)
  const after = rankTransitOptions(options, leg)
  assert.deepEqual(after, before)
  assert.equal(both.has(after[0].option.representative), true)
  assert.equal(both.has(after[0].option.variants[0]), true)
  assert.equal(both.has(after[1].option.representative), false)
  assert.equal(first.has(alternative), false)
  assert.deepEqual(markVariantSaved(both, alternative, false), first)
})

test('blank taps clear any selected turn or station before extending a new sketch', () => {
  for (const complete of [false, true]) {
    assert.equal(blankTap(0, complete), 'deselect')
    assert.equal(blankTap(3, complete), 'deselect')
  }
  assert.equal(blankTap(undefined, false), 'append')
  assert.equal(blankTap(undefined, true), undefined)
})

test('only walking gets an estimate, rounded up, and a typed or cleared value wins', () => {
  assert.equal(manualDuration('walk', 150), '2')
  assert.equal(manualDuration('walk', 150.1), '3')
  for (const mode of ['taxi', 'transit', 'other']) {
    assert.equal(manualDuration(mode, 150.1), '')
    assert.equal(manualDuration(mode, 150.1, '12'), '12')
  }
  assert.equal(manualDuration('walk', 150, '12'), '12')
  assert.equal(manualDuration('walk', 150, ''), '')
})

test('missing minutes appear on option and transport rows and sort last without changing the primary', () => {
  const missing = { id: 'a', kind: 'manual', durationMin: null, distanceM: 1200, timeSource: 'manual' }
  const timed = { id: 'b', durationMin: 0, distanceM: 500 }
  assert.equal(optionSummary(missing), '1.2 km · 時間未填')
  assert.equal(optionMetrics(missing), '1.2 km · 時間未填 · 手動')
  assert.equal(optionSummary(timed), '0 分 · 500 m')
  const leg = { draftKind: 'walk', draftDurationMin: 8 }
  assert.equal(primaryOption(leg, [missing, timed]), missing)
  assert.equal(primaryOption({ ...leg, primaryOptionId: 'b' }, [missing, timed]), timed)
  const times = [transportTime(leg, missing), transportTime(leg), transportTime(leg, timed),
    transportTime({ draftKind: 'pending' }), transportTime({ draftKind: 'straight' })]
  assert.deepEqual(times.sort((a, b) => a - b), [0, 8, Infinity, Infinity, Infinity])
})
