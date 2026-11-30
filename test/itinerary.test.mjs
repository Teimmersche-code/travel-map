import assert from 'node:assert/strict'
import test from 'node:test'
import { placeGroups, reorderGroup } from '../src/places/itinerary.ts'

const day = (id, date) => ({ id, date, title: id, color: '#336699', order: 0 })
const place = (id, dayId, order) => ({ id, dayId, order, name: id, category: 'sight' })
const stay = (id, checkInDate, checkOutDate) => ({ id, name: id, category: 'lodging', checkInDate, checkOutDate })

test('changes of accommodation show departure first and arrival after the regular places', () => {
  const days = [day('dated-a', '2027-04-01'), day('dated-b', '2027-04-02'), day('undated', null)]
  const places = [place('museum', 'dated-b', 5), place('early-walk', 'dated-b', 2),
    stay('old', '2027-04-01', '2027-04-02'), stay('new', '2027-04-02', '2027-04-03'),
    stay('candidate-stay', null, null), place('candidate', null, 0), place('missing-day', 'deleted', 1)]
  const [first, second, undated, candidates] = placeGroups(places, days, { kind: 'all' })
  assert.deepEqual(first.rows.map(row => [row.place.id, row.stay]), [['old', '入住']])
  assert.deepEqual(second.rows.map(row => [row.place.id, row.stay ?? row.number]),
    [['old', '退房'], ['early-walk', 1], ['museum', 2], ['new', '入住']])
  assert.deepEqual(undated.rows, [])
  assert.deepEqual(candidates.rows.map(row => row.place.id).sort(), ['candidate', 'candidate-stay', 'missing-day'])
  assert.equal(placeGroups(places, days, { kind: 'candidates' }).length, 1)
})

test('changes only order values needed when moving a regular place', () => {
  const days = [day('dated', '2027-04-02')]
  const places = [place('a', 'dated', 0), place('b', 'dated', 5), place('c', 'dated', 7), place('d', 'dated', 12),
    stay('lodging', '2027-04-01', '2027-04-03')]
  const [{ rows }] = placeGroups(places, days, { kind: 'day', id: 'dated' })
  assert.deepEqual(reorderGroup(rows, 'b', 'd'), [{ id: 'c', order: 5 }, { id: 'd', order: 7 }, { id: 'b', order: 12 }])
  assert.deepEqual(reorderGroup(rows, 'b', 'lodging'), [])
})
