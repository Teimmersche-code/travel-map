import type { Segment } from '../model/index.ts'
import type { Coordinates } from '../places/google-maps.ts'
import { decodePolyline, routeDistance, simplifyPolyline, storePolyline } from './polyline.ts'
import { routePoints } from './route-view.ts'
import { isValidSegments } from './segments.ts'

export type SketchPoint = Coordinates & { station?: string }
export const MAX_SKETCH_STATIONS = 15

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
