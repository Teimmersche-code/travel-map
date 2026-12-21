import type { DayEntry } from '../days/schedule.ts'
import type { DayFilter } from '../days/Days'
import type { PlaceEntry } from './data'

export type PlaceRow = { place: PlaceEntry, number?: number, stay?: string }
export type PlaceGroup = { day?: DayEntry, kind: 'day' | 'candidates' | 'lodging', rows: PlaceRow[] }

// An empty filter affects the camera only. It must not add markers or rows from other days.
export function mapFrame(visible: PlaceRow[], places: PlaceEntry[]) {
  if (visible.length) return { scope: 'selection', points: visible.map(row => row.place) } as const
  return { scope: places.length ? 'trip' : 'world', points: places } as const
}

const byOrder = (a: PlaceEntry, b: PlaceEntry) => a.order - b.order || a.id.localeCompare(b.id)
export const candidate = (place: PlaceEntry, days: DayEntry[]) => place.category === 'lodging'
  ? !place.checkInDate : !days.some(day => day.id === place.dayId)

function dayGroup(day: DayEntry, places: PlaceEntry[]): PlaceGroup {
  const date = day.date
  const regular = places.filter(place => place.category !== 'lodging' && place.dayId === day.id).sort(byOrder)
    .map((place, index) => ({ place, number: index + 1 }))
  const stays = date ? places.filter(place => place.category === 'lodging' && place.checkInDate &&
    place.checkInDate <= date && date <= (place.checkOutDate ?? place.checkInDate)).sort((a, b) => a.name.localeCompare(b.name, 'zh-TW'))
    .map(place => ({ place, stay: place.checkInDate === date ? place.checkOutDate === date ? '入住／退房' : '入住' :
      place.checkOutDate === date ? '退房' : '住宿' })) : []
  const checksOut = stays.filter(row => row.stay === '退房')
  const checksIn = stays.filter(row => row.stay === '入住')
  const rest = stays.filter(row => row.stay !== '退房' && (!checksOut.length || row.stay !== '入住'))
  return { day, kind: 'day', rows: [...checksOut, ...rest, ...regular, ...(checksOut.length ? checksIn : [])] }
}

export function placeGroups(places: PlaceEntry[], days: DayEntry[], filter: DayFilter): PlaceGroup[] {
  if (filter.kind === 'day') {
    const day = days.find(day => day.id === filter.id)
    return day ? [dayGroup(day, places)] : []
  }
  const candidates: PlaceGroup = { kind: 'candidates', rows: places.filter(place => candidate(place, days))
    .sort(byOrder).map(place => ({ place })) }
  if (filter.kind === 'candidates') return [candidates]
  const groups = days.map(day => dayGroup(day, places))
  const assigned = new Set(groups.flatMap(group => group.rows.map(row => row.place.id)))
  const otherStays = places.filter(place => place.category === 'lodging' && place.checkInDate && !assigned.has(place.id))
  if (otherStays.length) groups.push({ kind: 'lodging', rows: otherStays.map(place => ({ place })) })
  groups.push(candidates)
  return groups
}

export function nextPlaceOrder(places: PlaceEntry[], dayId: string | null) {
  return places.filter(place => place.dayId === dayId && place.category !== 'lodging')
    .reduce((max, place) => Math.max(max, place.order), -1) + 1
}

export function reorderGroup(rows: PlaceRow[], from: string, to: string) {
  const places = rows.filter(row => row.number !== undefined).map(row => row.place)
  const origin = places.findIndex(place => place.id === from)
  const destination = places.findIndex(place => place.id === to)
  if (origin < 0 || destination < 0 || origin === destination) return []
  const order = places.map(place => place.order)
  const [moved] = places.splice(origin, 1)
  places.splice(destination, 0, moved)
  const unique = new Set(order).size === order.length
  return places.flatMap((place, index) => {
    const next = unique ? order[index] : index
    return place.order === next ? [] : [{ id: place.id, order: next }]
  })
}
