import type { Leg } from '../model/index.ts'
import type { Coordinates } from '../places/google-maps.ts'
import { offlineHint } from '../trips/online.ts'
import { departureTime, groupJourneys, SEARCH_WINDOW_SECONDS, toSegment, type Itinerary, type QueryWindow } from './journeys.ts'
import { needsWalkingRoute } from './polyline.ts'

const endpoint = 'https://api.transitous.org/api/v6/plan'
export type Draft = Pick<Leg, 'draftKind' | 'draftPolyline' | 'draftDurationMin' | 'draftDistanceM'>
type Plan = { direct: Itinerary[]; itineraries: Itinerary[]; nextPageCursor?: string }

export function emptyDraft(draftKind: 'straight' | 'pending'): Draft {
  return { draftKind, draftPolyline: null, draftDurationMin: null, draftDistanceM: null }
}

let busy = false
const listeners = new Set<() => void>()
export const routeQueryBusy = () => busy
export function subscribeRouteQuery(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

async function plan(from: Coordinates, to: Coordinates, options: Record<string, string>, signal?: AbortSignal): Promise<Plan> {
  signal?.throwIfAborted()
  if (!navigator.onLine) throw new Error(offlineHint)
  const params = new URLSearchParams({
    fromPlace: `${from.lat},${from.lng}`, toPlace: `${to.lat},${to.lng}`, detailedLegs: 'true', ...options,
  })
  const timeout = AbortSignal.timeout(15000)
  const response = await fetch(endpoint + '?' + params, { signal: signal ? AbortSignal.any([timeout, signal]) : timeout })
  if (!response.ok) throw new Error(`Transitous HTTP ${response.status}`)
  const data = await response.json() as Plan
  signal?.throwIfAborted()
  if (!Array.isArray(data.direct) || !Array.isArray(data.itineraries)) throw new Error('Invalid Transitous response')
  return data
}

async function walking(from: Coordinates, to: Coordinates, signal?: AbortSignal): Promise<Draft> {
  if (!navigator.onLine) return emptyDraft('pending')
  if (!needsWalkingRoute(from, to)) return emptyDraft('straight')
  try {
    const result = await plan(from, to, { transitModes: '', directModes: 'WALK', maxDirectTime: '7200' }, signal)
    const leg = result.direct.find(item => item.legs.length === 1 && item.legs[0].mode === 'WALK')?.legs[0]
    if (!leg) return emptyDraft('straight')
    const segment = toSegment(leg)
    if (segment.distanceM === null || !Number.isFinite(segment.distanceM) || segment.distanceM < 0 ||
      segment.durationMin === null || !Number.isFinite(segment.durationMin) || segment.durationMin < 0) return emptyDraft('pending')
    return { draftKind: 'walk', draftPolyline: segment.polyline, draftDurationMin: segment.durationMin, draftDistanceM: segment.distanceM }
  } catch {
    signal?.throwIfAborted()
    return emptyDraft('pending')
  }
}

async function transit(from: Coordinates, to: Coordinates, window: QueryWindow, signal?: AbortSignal) {
  const options = {
    directModes: '', transitModes: 'TRANSIT', time: window.start.toISOString(), searchWindow: String(SEARCH_WINDOW_SECONDS),
    timetableView: 'true', detailedTransfers: 'true',
  }
  const first = await plan(from, to, options, signal)
  const cursor = first.nextPageCursor
  const nextStart = cursor?.match(/^LATER\|(\d+)$/)?.[1]
  const covered = first.itineraries.some(item => departureTime(item, window.basis) >= +window.end)
  if (!cursor || covered || (nextStart && Number(nextStart) * 1000 >= +window.end)) {
    return groupJourneys(first.itineraries, window)
  }
  const next = await plan(from, to, { ...options, pageCursor: cursor }, signal)
  return groupJourneys([...first.itineraries, ...next.itineraries], window)
}

export async function runRouteQuery<T>(operation: (queries: { walking: typeof walking; transit: typeof transit }) => Promise<T>, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted()
  if (busy) throw new Error('查詢中')
  busy = true
  listeners.forEach(listener => listener())
  // The operation owns the lock across paging and the walking/transit steps of a return trip.
  let tail: Promise<unknown> = Promise.resolve()
  function serial<A extends unknown[], R>(query: (...args: A) => Promise<R>) {
    return (...args: A) => {
      const result = tail.then(() => query(...args))
      tail = result.catch(() => undefined)
      return result
    }
  }
  try {
    return await operation({
      walking: serial((from, to) => walking(from, to, signal)),
      transit: serial((from, to, window) => transit(from, to, window, signal)),
    })
  } finally {
    await tail
    busy = false
    listeners.forEach(listener => listener())
  }
}
