import assert from 'node:assert/strict'
import test from 'node:test'
import { kmPerDegree, validateMapsRequest } from '../worker/maps-request.mjs'
import { availableMaps, coversPlace, planMapGroups, planOfflineMaps } from '../src/offline/map-plan.ts'
import { encodePolyline } from '../src/legs/polyline.ts'
import { mapFile } from '../src/offline/regions.ts'

const place = (id, x, y = 0) => ({ id, lng: x / kmPerDegree, lat: y / kmPerDegree })
const locations = values => values.map((x, index) => place(String(index), x))
const ids = groups => groups.map(group => group.places.map(point => point.id))
const leg = (from, to) => ({ id: 'leg', fromPlaceId: from.id, toPlaceId: to.id })
const option = (...points) => ({ legId: 'leg', segments: [{ polyline: encodePolyline(points) }] })
const region = (name, bbox, day = '01') => ({ name, file: mapFile(name), bbox, sizeBytes: 100, builtAt: `2026-12-${day}T00:00:00Z` })

test('3 km coverage uses each place latitude and exempts world edges', () => {
  for (const lat of [0, 47, 65, -47, -65]) {
    const longitudeMargin = 3 / (kmPerDegree * Math.cos(lat * Math.PI / 180))
    const latitudeMargin = 3 / kmPerDegree
    const bbox = [-longitudeMargin, lat - latitudeMargin, longitudeMargin, lat + latitudeMargin]
    assert.equal(coversPlace(bbox, { lat, lng: 0 }), true)
    assert.equal(coversPlace(bbox, { lat, lng: 0.00001 }), false)
    assert.equal(coversPlace(bbox, { lat: lat + 0.00001, lng: 0 }), false)
  }
  assert.ok(coversPlace([179, 84, 180, 85.05], { lat: 85.05, lng: 180 }))
  assert.ok(coversPlace([-180, -85.05, -179, -84], { lat: -85.05, lng: -180 }))
  assert.equal(coversPlace([179, 84, 180, 85.05], { lat: 85.06, lng: 180 }), false)
})

test('15 km components chain, split at the largest gap and ignore out-of-range latitudes', () => {
  assert.deepEqual(ids(planMapGroups(locations([0, 14.9, 30]))), [['0', '1'], ['2']])
  assert.deepEqual(ids(planMapGroups(locations([0, 15]))), [['0', '1']])
  assert.deepEqual(ids(planMapGroups(locations([0, 14.9, 28, 42, 56]))), [['0'], ['1', '2', '3', '4']])
  const chain = locations([0, 14, 28, 42])
  const outside = [{ lat: 86, lng: 0, id: 'north' }, { lat: -86, lng: 0, id: 'south' }]
  assert.deepEqual(ids(planMapGroups([...chain, ...outside])), [['0', '1', '2', '3']])
  assert.deepEqual(planOfflineMaps(outside, [], []), { missing: [], selected: [], groups: [], totalMaps: 0 })
})

test('saved options can merge split groups and include short routes, but not long routes or drafts', () => {
  const [a, b] = locations([0, 30])
  const connection = { ...leg(a, b), draftPolyline: option(a, b).segments[0].polyline }
  assert.deepEqual(ids(planMapGroups([a, b], [connection])), [['0'], ['1']])
  const bend = place('bend', 17, 7)
  const short = planMapGroups([a, b], [connection], [option(a, bend, b)])
  assert.deepEqual(ids(short), [['0', '1']])
  assert.ok(coversPlace(short[0].bbox, bend))
  assert.deepEqual(ids(planMapGroups([a, b], [connection], [option(a, place('bend', 15, 55), b)])), [['0'], ['1']])
  const [c, d] = locations([0, 12])
  const noLongBend = planMapGroups([c, d], [leg(c, d)], [option(c, place('bend', 6, 55), d)])
  assert.deepEqual(noLongBend, planMapGroups([c, d]))
  const split = locations([0, 14.5, 27.5, 40.5, 54, 67, 80])
  assert.deepEqual(ids(planMapGroups(split)), [['0'], ['1', '2', '3'], ['4', '5', '6']])
  const joined = planMapGroups(split, [leg(split[0], split[1])], [option(split[0], split[1])])
  assert.deepEqual(ids(joined), [['0', '1', '2', '3'], ['4', '5', '6']])
  assert.deepEqual(planMapGroups([...split].reverse(), [leg(split[0], split[1])], [option(split[0], split[1])]), joined)
})

test('generated boxes cover all places and pass the Worker for 3,000 seeded cases', () => {
  let seed = 0x7a12b8c0
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
  for (let run = 0; run < 3000; run++) {
    const lat = [0, 47, 65, -47, -65, 85.045, -85.045][run % 7]
    const lng = run % 5 === 0 ? 179.98 : run % 5 === 1 ? -179.98 : random() * 358 - 179
    const points = Array.from({ length: 3 + Math.floor(random() * 25) }, (_, i) => ({
      id: String(i), lat: Math.max(-85.05, Math.min(85.05, lat + (random() - 0.5) * 0.55)),
      lng: ((lng + (random() - 0.5) * 0.55 + 540) % 360) - 180,
    }))
    const groups = planMapGroups(points)
    assert.equal(groups.flatMap(group => group.places).length, points.length)
    for (const { places, bbox } of groups) {
      for (const point of places) assert.ok(coversPlace(bbox, point), JSON.stringify({ point, bbox }))
      assert.ok(validateMapsRequest({ kind: 'build', maps: [{ name: 'sample-map', label: '測試地圖', bbox }] }))
      const [west, south, east, north] = bbox
      const nearest = south <= 0 && north >= 0 ? 0 : Math.min(Math.abs(south), Math.abs(north))
      assert.ok((east - west) * kmPerDegree * Math.cos(nearest * Math.PI / 180) <= 50)
      assert.ok((north - south) * kmPerDegree <= 50)
    }
    assert.deepEqual(planMapGroups([...points].reverse()), groups)
  }
})

test('ready maps are chosen by coverage, then build time and name, using current host bounds', () => {
  const [a, b, c, d] = locations([0, 10, 20, 100])
  const broad = [-0.04, -0.04, 0.22, 0.04]
  const big = region('big', broad)
  const newerA = region('alpha', broad, '02')
  const newerB = region('beta', broad, '02')
  const small = region('small', [-0.03, -0.04, 0.04, 0.04], '03')
  assert.deepEqual(availableMaps([a, b, c, d], [], [small, big, newerB, newerA]), {
    selected: [{ region: newerA, places: [a, b, c] }], remaining: [d],
  })
  const current = region('big', small.bbox)
  const plan = planOfflineMaps([a, b, c, d], [big, region('removed', [-2, -2, 2, 2])], [current, newerB])
  assert.deepEqual(plan.missing, [b, c, d])
  assert.deepEqual(plan.selected, [{ region: newerB, places: [b, c] }])
  assert.deepEqual(ids(plan.groups), [['3']])
  assert.equal(plan.totalMaps, 3)
})

test('too-large ranges split repeatedly and do not merge again through saved routes', () => {
  const points = locations([0, 5, 10, 15, 20, 200])
  const routes = [leg(points[0], points[4])], options = [option(points[0], points[4])]
  const base = planMapGroups(points, routes, options)
  const firstBounds = [base[0].bbox]
  const first = planMapGroups(points, routes, options, firstBounds)
  assert.equal(first.length, 3)
  assert.equal(first[2].places[0].id, '5')
  assert.deepEqual(first[2], base[1])
  const second = [...firstBounds, first[0].bbox]
  const again = planMapGroups(points, routes, options, second)
  assert.equal(again.length, 4)
  assert.deepEqual(planMapGroups([...points].reverse(), routes, options, second), again)
  assert.equal(new Set(again.flatMap(group => group.places.map(point => point.id))).size, points.length)
})
