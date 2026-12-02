import assert from 'node:assert/strict'
import test from 'node:test'
import { encodePolyline } from '../src/legs/polyline.ts'
import { routeFeatures, visibleRoutes } from '../src/map/route-features.ts'

const leg = { id: 'a_b', fromPlaceId: 'a', toPlaceId: 'b', draftKind: 'pending', primaryOptionId: 'o2' }
const from = { lng: 13, lat: 47 }
const to = { lng: 13.01, lat: 47 }
const segment = { mode: 'train', line: 'T1', durationMin: 5, polyline: encodePolyline([from, to]) }
const first = { id: 'o1', kind: 'transit', durationMin: 5, distanceM: 750, segments: [segment] }
const second = { ...first, id: 'o2', segments: [{ ...segment, mode: 'bus', line: 'B2' }] }

test('route map filters both endpoints before applying selection', () => {
  const one = new Set(['a'])
  const both = new Set(['a', 'b'])
  assert.deepEqual(visibleRoutes([leg], one, true), [])
  assert.deepEqual(visibleRoutes([leg], both, false), [])
  assert.deepEqual(visibleRoutes([leg], both, false, 'b'), [leg])
  assert.deepEqual(visibleRoutes([leg], both, true), [leg])
})

test('maps drafts, primary options, expanded labels, and previews at route positions', () => {
  const entry = { leg, from, to, options: [], previews: [], expanded: false }
  const draft = routeFeatures([entry]).features.map(feature => feature.properties)
  assert.deepEqual(draft.map(props => props.kind), ['draft', 'label'])
  assert.equal(draft[1].label, '待查詢')
  const primary = routeFeatures([{ ...entry, options: [first, second] }]).features
  assert.equal(primary[0].properties.line, 'B2')
  assert.equal(primary[1].properties.icon, 'route-icon-bus')
  assert.ok(Math.abs(primary[1].geometry.coordinates[0] - 13.005) < 1e-8)
  const expanded = routeFeatures([{ ...entry, options: [first, second], expanded: true, previews: [first] }]).features
  assert.deepEqual(expanded.map(feature => feature.properties.kind), ['confirmed', 'label', 'confirmed', 'label', 'preview'])
  assert.equal(expanded[1].properties.label, 'A 5 分')
  assert.equal(expanded[3].properties.label, 'B 5 分 · 750 m')
})

test('adds the time source after the map label metrics', () => {
  const features = routeFeatures([{
    leg, from, to, options: [{ ...first, timeSource: 'manual' }, { ...second, timeSource: 'google', distanceM: 8200, durationMin: 35 }],
    expanded: true, previews: [],
  }]).features
  assert.deepEqual(features.filter(item => item.properties.kind === 'label').map(item => item.properties.label),
    ['A 5 分 · 手動', 'B 35 分 · 8.2 km · Google'])
})
