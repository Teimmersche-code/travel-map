import { distanceMeters, type Coordinates } from '../places/google-maps.ts'

export const MAX_POLYLINE_LENGTH = 20_000
export const WALK_DRAFT_MAX_KM = 5
export const RELOCATION_THRESHOLD_M = 100

export function decodePolyline(points: string, precision = 6): Coordinates[] {
  if (precision !== 6 && precision !== 7) throw new Error('Unsupported polyline precision')
  const scale = 10 ** precision
  let index = 0
  let lat = 0
  let lng = 0
  const coordinates: Coordinates[] = []
  function readDelta() {
    let value = 0
    for (let shift = 0; shift <= 30 && index < points.length; shift += 5) {
      const byte = points.charCodeAt(index++) - 63
      if (byte < 0 || byte > 63) break
      value += (byte & 31) * 2 ** shift
      if (byte < 32) return value % 2 ? -(value + 1) / 2 : value / 2
    }
    throw new Error('Invalid polyline encoding')
  }
  while (index < points.length) {
    lat += readDelta()
    lng += readDelta()
    if (Math.abs(lat) > 90 * scale || Math.abs(lng) > 180 * scale) {
      throw new Error('Polyline coordinate out of bounds')
    }
    coordinates.push({ lat: lat / scale, lng: lng / scale })
  }
  return coordinates
}

export function encodePolyline(coordinates: readonly Coordinates[], precision = 6): string {
  const scale = 10 ** precision
  let previousLat = 0
  let previousLng = 0
  let points = ''
  function writeDelta(delta: number) {
    let value = delta < 0 ? -2 * delta - 1 : 2 * delta
    while (value >= 32) {
      points += String.fromCharCode(95 + value % 32)
      value = Math.floor(value / 32)
    }
    points += String.fromCharCode(63 + value)
  }
  for (const point of coordinates) {
    const lat = Math.round(point.lat * scale)
    const lng = Math.round(point.lng * scale)
    writeDelta(lat - previousLat)
    writeDelta(lng - previousLng)
    previousLat = lat
    previousLng = lng
  }
  return points
}

function simplify(coordinates: readonly Coordinates[], tolerance: number) {
  if (coordinates.length <= 2) return coordinates
  const metersPerDegree = Math.PI * 6_371_008.8 / 180
  const longitudeScale = metersPerDegree * Math.cos(coordinates[0].lat * Math.PI / 180)
  let longitude = coordinates[0].lng
  const projected = coordinates.map((point, index) => {
    if (index) longitude += ((point.lng - coordinates[index - 1].lng + 540) % 360) - 180
    return { x: longitude * longitudeScale, y: point.lat * metersPerDegree }
  })
  const last = coordinates.length - 1
  const keep = new Uint8Array(coordinates.length)
  keep[0] = keep[last] = 1
  const pending = [[0, last]]
  while (pending.length) {
    const [start, end] = pending.pop()!
    const a = projected[start]
    const dx = projected[end].x - a.x
    const dy = projected[end].y - a.y
    const lengthSquared = dx * dx + dy * dy
    let furthest = tolerance * tolerance
    let split = start
    for (let i = start + 1; i < end; i++) {
      const x = projected[i].x - a.x
      const y = projected[i].y - a.y
      const t = lengthSquared ? Math.min(1, Math.max(0, (x * dx + y * dy) / lengthSquared)) : 0
      const distanceSquared = (x - t * dx) ** 2 + (y - t * dy) ** 2
      if (distanceSquared > furthest) {
        furthest = distanceSquared
        split = i
      }
    }
    if (split !== start) {
      keep[split] = 1
      pending.push([start, split], [split, end])
    }
  }
  return coordinates.filter((_, index) => keep[index])
}

export function storePolyline(coordinates: readonly Coordinates[]): string {
  let tolerance = 5
  let points = encodePolyline(simplify(coordinates, tolerance))
  while (points.length > MAX_POLYLINE_LENGTH) {
    tolerance *= 2
    points = encodePolyline(simplify(coordinates, tolerance))
  }
  return points
}

export function routeDistance(coordinates: readonly Coordinates[]): number {
  let distance = 0
  for (let i = 1; i < coordinates.length; i++) {
    distance += distanceMeters(coordinates[i - 1], coordinates[i])
  }
  return Math.round(distance)
}

export function needsWalkingRoute(from: Coordinates, to: Coordinates) {
  return distanceMeters(from, to) <= WALK_DRAFT_MAX_KM * 1000
}
