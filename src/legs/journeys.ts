import type { Leg, LegOption, Segment } from '../model/index.ts'
import { decodePolyline, routeDistance, storePolyline } from './polyline.ts'
import { isValidSegments } from './segments.ts'
import { formatDate } from '../ui/date-label.ts'
import { timezoneName } from '../ui/timezone.ts'

export type QueryBasis = NonNullable<LegOption['queryBasis']>
export const SEARCH_WINDOW_SECONDS = 7200
export const DEFAULT_VISIBLE_TRANSIT_OPTIONS = 3
type Stop = { name?: string; track?: string | null; scheduledTrack?: string | null }

export type TransitousLeg = {
  mode: string
  duration: number
  distance?: number
  displayName?: string | null
  routeShortName?: string | null
  headsign?: string | null
  from: Stop
  to: Stop
  intermediateStops?: Stop[] | null
  legGeometry?: { points: string; precision: number }
  scheduledStartTime?: string
  scheduledEndTime?: string
  tripId?: string
  cancelled?: boolean
}

export type Itinerary = {
  duration: number
  startTime: string
  endTime: string
  legs: TransitousLeg[]
  id?: string
}

export type QueryWindow = {
  basis: QueryBasis
  start: Date
  end: Date
  date: string
  timezone: string
}

export type TransitVariant = {
  segments: Segment[]
  mainSegmentIndex: number
  durationMin: number
  distanceM: number
  transfers: number
  departures: number[]
}

export type TransitOption = {
  key: string
  representative: TransitVariant
  variants: TransitVariant[]
  departuresInWindow: number
}

const transitModes: ReadonlyMap<string, Segment['mode']> = new Map([
  ...['RAIL', 'HIGHSPEED_RAIL', 'LONG_DISTANCE', 'NIGHT_RAIL', 'REGIONAL_RAIL',
    'REGIONAL_FAST_RAIL', 'SUBURBAN'].map(mode => [mode, 'train'] as const),
  ['SUBWAY', 'metro'], ['METRO', 'metro'], ['TRAM', 'tram'], ['BUS', 'bus'],
  ['COACH', 'bus'], ['WALK', 'walk'],
])

export function segmentMode(mode: string): Segment['mode'] {
  return transitModes.get(mode) ?? 'other'
}

function truncate(value: string | null | undefined, limit: number) {
  return value ? Array.from(value).slice(0, limit).join('') : null
}

function stationName(name: string | undefined, walking: boolean) {
  return walking || name === 'START' || name === 'END' ? null : truncate(name, 200)
}

function routeName(leg: TransitousLeg) {
  return leg.displayName || leg.routeShortName
}

export function toSegment(leg: TransitousLeg): Segment {
  if (!leg.legGeometry || ![6, 7].includes(leg.legGeometry.precision)) throw new Error('Missing route geometry')
  const coordinates = decodePolyline(leg.legGeometry.points, leg.legGeometry.precision)
  if (!coordinates.length) throw new Error('Empty route geometry')
  const mode = segmentMode(leg.mode)
  const walking = mode === 'walk'
  return {
    mode,
    line: truncate(routeName(leg), 50),
    headsign: truncate(leg.headsign, 200),
    fromName: stationName(leg.from.name, walking),
    toName: stationName(leg.to.name, walking),
    platform: walking ? null : truncate(leg.from.track || leg.from.scheduledTrack, 20),
    stops: walking ? null : (leg.intermediateStops?.length ?? 0) + 1,
    durationMin: leg.duration / 60,
    distanceM: walking ? leg.distance ?? null : routeDistance(coordinates),
    polyline: storePolyline(coordinates),
  }
}

function calendarClock(timezone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
}

export function queryWindow(basis: QueryBasis, timezone: string, now: Date): QueryWindow {
  const clock = calendarClock(timezone)
  const parts = (date: Date) => Object.fromEntries(clock.formatToParts(date).map(({ type, value }) => [type, Number(value)]))
  const { year, month, day } = parts(now)
  let start = now
  let date = new Date(Date.UTC(year, month - 1, day))
  if (basis === 'weekdayDaytime') {
    date = new Date(Date.UTC(year, month - 1, day + 1, 10))
    while (date.getUTCDay() === 0 || date.getUTCDay() === 6) date.setUTCDate(date.getUTCDate() + 1)
    const local = parts(date)
    const localAsUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute)
    start = new Date(2 * date.getTime() - localAsUtc)
  }
  return { basis, start, end: new Date(start.getTime() + SEARCH_WINDOW_SECONDS * 1000), date: date.toISOString().slice(0, 10), timezone }
}

export function departureTime(itinerary: Itinerary, basis: QueryBasis) {
  return Date.parse(basis === 'weekdayDaytime' ? itinerary.legs[0]?.scheduledStartTime ?? itinerary.startTime : itinerary.startTime)
}

export function formatWeekdayHeadway(count: number) {
  return count === 1 ? '10–12 時僅 1 班' : `以平日白天班次估算 · 約每 ${Math.round(120 / count)} 分一班`
}

function queryClockText(date: Date, timezone: string) {
  const parts = Object.fromEntries(calendarClock(timezone).formatToParts(date).map(({ type, value }) => [type, value]))
  return `${formatDate(`${parts.year}-${parts.month}-${parts.day}`)} ${parts.hour}:${parts.minute}`
}

export function formatNowQuery(date: Date, timezone: string) {
  return `依 ${queryClockText(date, timezone)}（${timezoneName(timezone)}）查詢`
}

export function formatWeekdayQuery(date: string, timezone: string) {
  return `依 ${formatDate(date)}平日 10:00–12:00 · ${timezoneName(timezone)}`
}

export function formatNowDepartures(window: QueryWindow, departures: readonly number[], includeQuery = true) {
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: window.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  return `${includeQuery ? formatNowQuery(window.start, window.timezone) + ' · ' : ''}接下來 ${departures.map(value => time.format(value)).join('、')} 出發`
}

export function noTransitResults(window: QueryWindow) {
  if (window.basis === 'now') return [
    `現在起 2 小時內查無班次（${formatNowQuery(window.start, window.timezone)}）。可改按「查詢大眾運輸」看平日白天班次。`,
  ]
  return [
    '查無大眾運輸路線',
    '起點或終點附近步行 15 分內可能沒有車站。可把最近的車站、纜車站或登山口新增為地點，分段建立連線。',
  ]
}

function transitLegKey(leg: TransitousLeg) {
  const name = routeName(leg) || leg.mode
  if (segmentMode(leg.mode) !== 'train') return name
  const trainType = name.match(/^\p{L}+/u)?.[0].toUpperCase() ?? name
  return ['train', trainType, leg.from.name, leg.to.name]
}

function rideDuration(leg: TransitousLeg) {
  const scheduled = Date.parse(leg.scheduledEndTime ?? '') - Date.parse(leg.scheduledStartTime ?? '')
  return Number.isFinite(scheduled) ? scheduled / 1000 : leg.duration
}

type Journey = { departure: number; duration: number; legs: TransitousLeg[]; mainSegmentIndex: number }

function summarizeVariant(journeys: Journey[]) {
  const durations = journeys.map(row => row.duration).sort((a, b) => a - b)
  const middle = Math.floor(durations.length / 2)
  const median = durations.length % 2 ? durations[middle] : (durations[middle - 1] + durations[middle]) / 2
  const ordered = [...journeys].sort((a, b) => Math.abs(a.duration - median) - Math.abs(b.duration - median) || a.departure - b.departure)
  for (const journey of ordered) {
    try {
      const segments = journey.legs.map(toSegment)
      if (!isValidSegments(segments)) continue
      const variant: TransitVariant = {
        segments, mainSegmentIndex: journey.mainSegmentIndex,
        departures: journeys.map(row => row.departure).sort((a, b) => a - b),
        durationMin: Math.round(median / 60),
        distanceM: Math.round(segments.reduce((total, segment) => total + (segment.distanceM ?? 0), 0)),
        transfers: segments.filter(segment => segment.mode !== 'walk').length - 1,
      }
      return { median, variant }
    } catch {
      // One unusable geometry need not hide other departures of this route.
    }
  }
}

export function groupJourneys(itineraries: readonly Itinerary[], window: QueryWindow): TransitOption[] {
  const groups = new Map<string, { rides: Set<string>; variants: Map<string, Map<string, Journey>> }>()
  for (const itinerary of itineraries) {
    const { legs } = itinerary
    if (!Array.isArray(legs) || legs.length > 16 || legs.some(leg => leg.cancelled)) continue
    const transit = legs.filter(leg => leg.mode !== 'WALK')
    if (!transit.length) continue
    const departure = departureTime(itinerary, window.basis)
    if (!Number.isFinite(departure) || departure < +window.start || departure >= +window.end) continue
    const scheduledEnd = legs[legs.length - 1].scheduledEndTime
    const duration = window.basis === 'weekdayDaytime' && scheduledEnd
      ? (Date.parse(scheduledEnd) - departure) / 1000 : itinerary.duration
    if (!Number.isFinite(duration) || duration < 0) continue
    const main = transit.reduce((longest, leg) => rideDuration(leg) > rideDuration(longest) ? leg : longest)
    const groupKey = JSON.stringify(transitLegKey(main))
    const group = groups.get(groupKey) ?? { rides: new Set<string>(), variants: new Map<string, Map<string, Journey>>() }
    const rideKey = main.tripId ? JSON.stringify(['trip', main.tripId]) :
      JSON.stringify(['scheduled', main.scheduledStartTime, main.from.name])
    group.rides.add(rideKey)
    const variantKey = JSON.stringify(transit.map(transitLegKey))
    const variant = group.variants.get(variantKey) ?? new Map<string, Journey>()
    const trips = transit.map(leg => leg.tripId)
    const identity = trips.every(Boolean) ? JSON.stringify([departure, trips]) :
      itinerary.id ?? JSON.stringify([departure, duration,
        transit.map(leg => [routeName(leg) || leg.mode, leg.from.name, leg.to.name])])
    if (!variant.has(identity)) variant.set(identity, { departure, duration, legs, mainSegmentIndex: legs.indexOf(main) })
    group.variants.set(variantKey, variant)
    groups.set(groupKey, group)
  }

  const options = []
  for (const [key, group] of groups) {
    const ranked = [...group.variants.values()].map(journeys => summarizeVariant([...journeys.values()]))
      .filter(row => row !== undefined)
      .sort((a, b) => a.median - b.median || b.variant.departures.length - a.variant.departures.length ||
        a.variant.departures[0] - b.variant.departures[0])
    const [first, ...rest] = ranked
    if (!first) continue
    options.push({ median: first.median, option: {
      key, representative: first.variant, variants: rest.map(row => row.variant), departuresInWindow: group.rides.size,
    } })
  }
  return options.sort((a, b) => a.median - b.median).map(row => row.option)
}

export function rankTransitOptions(options: readonly TransitOption[], draft: Pick<Leg, 'draftKind' | 'draftDurationMin'>) {
  const walkMinutes = draft.draftKind === 'walk' && draft.draftDurationMin !== null ? Math.round(draft.draftDurationMin) : null
  return options.map(option => ({
    option,
    slowerThanWalkMinutes: walkMinutes !== null && Math.round(option.representative.durationMin) >= walkMinutes ? walkMinutes : null,
  })).sort((a, b) => Number(a.slowerThanWalkMinutes !== null) - Number(b.slowerThanWalkMinutes !== null) ||
    a.option.representative.durationMin - b.option.representative.durationMin)
}

// Variants keep their identity for the lifetime of one query, even when groups are re-ranked.
export function markVariantSaved(saved: ReadonlySet<TransitVariant> | undefined, variant: TransitVariant, value = true) {
  const next = new Set(saved)
  if (value) next.add(variant)
  else next.delete(variant)
  return next
}
