import assert from 'node:assert/strict'
import test from 'node:test'
import { fitTopPadding } from '../src/map/fit-padding.ts'

test('adds the safe area actually covering the top of the map', () => {
  assert.equal(fitTopPadding(46, { top: 0, bottom: 450 }, 59), 105)
  assert.equal(fitTopPadding(46, { top: 20, bottom: 450 }, 59), 85)
  assert.equal(fitTopPadding(5, { top: 20, bottom: 50 }, 59), 35)
})

test('keeps the base padding when there is no safe area overlap', () => {
  assert.equal(fitTopPadding(46, { top: 0, bottom: 450 }, 0), 46)
  assert.equal(fitTopPadding(46, { top: 59, bottom: 450 }, 59), 46)
  assert.equal(fitTopPadding(30, { top: 64, bottom: 244 }, 59), 30)
})
