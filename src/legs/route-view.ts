import type { Leg, LegOption, Segment } from '../model'
import { distanceMeters, type Coordinates } from '../places/google-maps.ts'
import { decodePolyline, RELOCATION_THRESHOLD_M } from './polyline.ts'

export type RouteMode = Segment['mode'] | 'transit' | 'taxi'
export const modeLabels: Record<RouteMode, string> = {
  walk: '步行', train: '火車', metro: '地鐵', tram: '電車', bus: '公車', other: '其他',
  transit: '大眾運輸', taxi: '計程車',
}

export const modeIcons: Record<RouteMode, string> = {
  walk: '🚶', train: '🚆', metro: '🚇', tram: '🚋', bus: '🚌', other: '↗',
  transit: '🚍', taxi: '🚕',
}

export const relocationHint = '路線可能不準，可重新查詢'
export const formatDistance = (meters: number) => meters < 1000 ? Math.round(meters) + ' m' : (meters / 1000).toFixed(1) + ' km'
export const routeDuration = (minutes: number | null) => minutes === null ? '' : Math.round(minutes) + ' 分'
export const routeMetrics = (minutes: number | null, meters: number | null) =>
  [routeDuration(minutes), meters === null ? '' : formatDistance(meters)].filter(Boolean).join(' · ')

export function optionSummary(option: Pick<LegOption, 'durationMin' | 'distanceM'>) {
  const text = routeMetrics(option.durationMin, option.distanceM)
  return option.durationMin === null ? [text, '時間未填'].filter(Boolean).join(' · ') : text
}

export function transportTime(leg: Pick<Leg, 'draftKind' | 'draftDurationMin'>, primary?: Pick<LegOption, 'durationMin'>) {
  const minutes = primary ? primary.durationMin : leg.draftKind === 'walk' ? leg.draftDurationMin : null
  return minutes ?? Infinity
}

export function optionMetrics(option: Pick<LegOption, 'durationMin' | 'distanceM' | 'timeSource'>, withDistance = true) {
  const text = withDistance ? optionSummary(option) : routeDuration(option.durationMin)
  const source = option.timeSource === 'google' ? 'Google' : option.timeSource === 'manual' ? '手動' : ''
  return [text, source].filter(Boolean).join(' · ')
}

export function optionLetter(index: number): string {
  const letter = String.fromCharCode(65 + index % 26)
  return index < 26 ? letter : optionLetter(Math.floor(index / 26) - 1) + letter
}

export function optionMode(option: Pick<LegOption, 'kind' | 'segments' | 'manualMode'>): RouteMode {
  if (option.kind === 'manual') return option.manualMode ?? 'other'
  let longest: Segment | undefined
  for (const segment of option.segments) {
    if (segment.mode !== 'walk' && (!longest || (segment.durationMin ?? 0) > (longest.durationMin ?? 0))) longest = segment
  }
  return longest?.mode ?? 'walk'
}

export function segmentEndpoints(fromName: string | null, toName: string | null) {
  return [fromName, toName].filter(Boolean).join(' → ')
}

export function manualSegmentLabels(option: Pick<LegOption, 'segments' | 'manualMode'>, index: number, from: string, to: string) {
  const segment = option.segments[index]
  return {
    title: modeLabels[option.manualMode ?? 'other'],
    endpoints: segmentEndpoints(index === 0 ? from : segment.fromName,
      index === option.segments.length - 1 ? to : segment.toName),
  }
}

export function primaryOption<T extends { id: string }>(leg: Leg, options: readonly T[]) {
  return options.find(option => option.id === leg.primaryOptionId) ?? options[0]
}

export function routePoints(polyline: string | null): Coordinates[] {
  if (!polyline) return []
  try { return decodePolyline(polyline) } catch { return [] }
}

export function draftLabel(leg: Leg, from: Coordinates, to: Coordinates) {
  if (leg.draftKind === 'walk') return '約 ' + routeDuration(leg.draftDurationMin)
  if (leg.draftKind === 'pending') return '待查詢'
  return '直線 ' + (distanceMeters(from, to) / 1000).toFixed(1) + ' km'
}

export function routeNeedsRefresh(leg: Leg, options: readonly LegOption[], from: Coordinates, to: Coordinates) {
  const routes = [[leg.draftPolyline], ...options.map(option => option.segments.map(segment => segment.polyline))]
  return routes.some(polylines => {
    const start = routePoints(polylines[0])[0]
    const end = routePoints(polylines[polylines.length - 1]).at(-1)
    return (start && distanceMeters(start, from) > RELOCATION_THRESHOLD_M) ||
      (end && distanceMeters(end, to) > RELOCATION_THRESHOLD_M)
  })
}

export function connectionPoints(leg: Leg, options: readonly LegOption[], from: Coordinates, to: Coordinates) {
  const points = options.length ? options.flatMap(option => option.segments.flatMap(segment => routePoints(segment.polyline)))
    : routePoints(leg.draftPolyline)
  return [from, ...points, to]
}
