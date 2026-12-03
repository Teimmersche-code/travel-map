import test from 'node:test'
import assert from 'node:assert/strict'
import { regionsForTile } from '../src/map/offline-tiles.ts'

const older = { region: { file: 'west', bbox: [-10, 0, 5, 20], builtAt: '2026-01-01T00:00:00Z' } }
const newer = { region: { file: 'east', bbox: [0, 0, 20, 20], builtAt: '2026-02-01T00:00:00Z' } }
test('local tiles prefer the latest overlapping archive, then try another covering archive', () => {
  assert.deepEqual(regionsForTile([older, newer], 4, 8, 7), [newer, older])
  assert.deepEqual(regionsForTile([older, newer], 4, 7, 7), [older])
  assert.deepEqual(regionsForTile([older, newer], 4, 1, 1), [])
})
