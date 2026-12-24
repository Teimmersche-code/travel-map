import assert from 'node:assert/strict'
import test from 'node:test'
import { fitTopPadding, tripFitPadding } from '../src/map/fit-padding.ts'

test('adds the safe area actually covering the top of the map', () => {
  assert.equal(fitTopPadding(46, { top: 0, bottom: 450 }, 59), 105)
  assert.equal(fitTopPadding(46, { top: 20, bottom: 450 }, 59), 85)
  assert.equal(fitTopPadding(5, { top: 20, bottom: 50 }, 59), 35)
})

test('the trip camera reserves the open bottom panel without double-counting the desktop sidebar', () => {
  assert.deepEqual(tripFitPadding({ left: 0, top: 0, bottom: 844, height: 844, width: 390 },
    { bottom: 110 }, { top: 267, right: 390 }), { left: 46, right: 46, top: 149.25, bottom: 616.25 })
  assert.deepEqual(tripFitPadding({ left: 340, top: 0, bottom: 900, height: 900, width: 1100 },
    { bottom: 70 }, { top: 70, right: 340 }), { left: 46, right: 46, top: 42, bottom: 42 })
})

test('keeps the base padding when there is no safe area overlap', () => {
  assert.equal(fitTopPadding(46, { top: 0, bottom: 450 }, 0), 46)
  assert.equal(fitTopPadding(46, { top: 59, bottom: 450 }, 59), 46)
  assert.equal(fitTopPadding(30, { top: 64, bottom: 244 }, 59), 30)
})

test('the sidebar camera adds only the part of the content inset that covers the map', () => {
  const map = { left: 340, top: 20, bottom: 834, height: 814, width: 854 }
  assert.deepEqual(tripFitPadding(map, { bottom: 90 }, { top: 90, right: 340 }, undefined, 64),
    { left: 46, right: 46, top: 86, bottom: 42 })
})
