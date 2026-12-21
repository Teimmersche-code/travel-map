import type { LegOption, Segment } from '../model/index.ts'
import type { Coordinates } from '../places/google-maps.ts'
import { decodePolyline, routeDistance, simplifyPolyline, storePolyline } from './polyline.ts'
import { routePoints } from './route-view.ts'
import { isValidSegments } from './segments.ts'

export type SketchPoint = Coordinates & { station?: string }
export const MAX_SKETCH_STATIONS = 15
export type SketchEdit =
  | { type: 'insert' | 'move'; index: number; point: Coordinates }
  | { type: 'station'; index: number; name?: string }
  | { type: 'delete'; index: number }
  | { type: 'undo' }

export function manualDuration(mode: LegOption['manualMode'] | undefined, meters: number, input?: string) {
  return input ?? (mode === 'walk' ? String(Math.ceil(meters / 75)) : '')
}

export function blankTap(selected: number | undefined, complete: boolean) {
  if (selected !== undefined) return 'deselect'
  if (!complete) return 'append'
}

export function updateSketchHistory(history: SketchPoint[][], edit: SketchEdit) {
  if (edit.type === 'undo') return history.length > 1 ? history.slice(0, -1) : history
  const turns = history[history.length - 1]
  const next = turns.slice()
  if (edit.type === 'insert') next.splice(edit.index, 0, edit.point)
  else {
    const turn = next[edit.index]
    if (!turn) return history
    if (edit.type === 'move') next[edit.index] = { ...turn, ...edit.point }
    if (edit.type === 'delete') next.splice(edit.index, 1)
    if (edit.type === 'station') {
      if (edit.name === turn.station) return history
      const { lat, lng } = turn
      next[edit.index] = edit.name ? { lat, lng, station: edit.name } : { lat, lng }
    }
  }
  return [...history, next]
}

export function sketchLines<T>(path: T[], complete: boolean) {
  return complete ? { solid: path, tail: [] } : { solid: path.slice(0, -1), tail: path.slice(-2) }
}

type Pixel = { x: number; y: number }
export function closestSketchEdge(points: readonly Pixel[], pointer: Pixel, radius: number) {
  let closest: { index: number; point: Pixel } | undefined
  let best = radius
  for (let i = 1; i < points.length; i++) {
    const start = points[i - 1]
    const end = points[i]
    const dx = end.x - start.x
    const dy = end.y - start.y
    const length = dx * dx + dy * dy
    if (!length) continue
    const ratio = Math.max(0, Math.min(1, ((pointer.x - start.x) * dx + (pointer.y - start.y) * dy) / length))
    const point = { x: start.x + ratio * dx, y: start.y + ratio * dy }
    const distance = Math.hypot(pointer.x - point.x, pointer.y - point.y)
    if (distance < best) {
      closest = { index: i - 1, point }
      best = distance
    }
  }
  return closest
}

export function sketchInterior(segments: readonly Segment[]): SketchPoint[] {
  return segments.flatMap((segment, index) => {
    const points = simplifyPolyline(routePoints(segment.polyline), 10)
    const turns: SketchPoint[] = points.slice(1, -1)
    const boundary = points.at(-1)
    if (boundary && index < segments.length - 1) {
      const station = segment.toName ?? segments[index + 1].fromName
      turns.push(station ? { ...boundary, station } : boundary)
    }
    return turns
  })
}

export function buildSketch(from: Coordinates, to: Coordinates, turns: readonly SketchPoint[], walking: boolean) {
  const points: SketchPoint[] = [from, ...turns, to]
  const segments: Segment[] = []
  let start = 0
  let fromName: string | null = null
  for (let end = 1; end < points.length; end++) {
    const toName = end === points.length - 1 ? null : points[end].station ?? null
    if (!toName && end < points.length - 1) continue
    const polyline = storePolyline(points.slice(start, end + 1))
    segments.push({
      mode: walking ? 'walk' : 'other',
      fromName, toName, line: null, headsign: null, platform: null, stops: null,
      durationMin: null, distanceM: routeDistance(decodePolyline(polyline)), polyline,
    })
    start = end
    fromName = toName
  }
  if (!isValidSegments(segments)) throw new Error('方案分段格式錯誤，無法儲存。')
  const distanceM = segments.reduce((total, segment) => total + (segment.distanceM ?? 0), 0)
  return { segments, distanceM }
}
