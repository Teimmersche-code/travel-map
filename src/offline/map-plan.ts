import { kmPerDegree } from '../../worker/maps-request.mjs'
import { decodePolyline } from '../legs/polyline.ts'
import type { Leg, LegOption, Region } from '../model/index.ts'
import { distanceMeters, type Coordinates } from '../places/google-maps.ts'

export type Bounds = Region['bbox']
export type MapPlace = Coordinates & { id: string }
export type MapGroup<T extends MapPlace = MapPlace> = { places: T[]; bbox: Bounds }
type RouteLeg = Pick<Leg, 'fromPlaceId' | 'toPlaceId'> & { id: string }
type RouteOption = Pick<LegOption, 'legId' | 'segments'>

const latitudeLimit = 85.05
const marginKm = 3
const limitKm = 50
const radians = Math.PI / 180
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0
const longitudeScale = (latitude: number) => kmPerDegree * Math.cos(latitude * radians)

export function coversPlace([west, south, east, north]: Bounds, { lat, lng }: Coordinates) {
  if (lng < west || lng > east || lat < south || lat > north || Math.abs(lat) > latitudeLimit) return false
  const scale = longitudeScale(lat)
  // Allow rounding error when the distance is exactly 3 km.
  const enough = (distance: number) => distance >= marginKm - 1e-9
  return (west === -180 || enough((lng - west) * scale)) &&
    (east === 180 || enough((east - lng) * scale)) &&
    (south === -latitudeLimit || enough((lat - south) * kmPerDegree)) &&
    (north === latitudeLimit || enough((north - lat) * kmPerDegree))
}

export function missingMapPlaces<T extends MapPlace>(places: readonly T[], trip: readonly Region[], host: readonly Region[]) {
  const tripFiles = new Set(trip.map(region => region.file))
  const existing = host.filter(region => tripFiles.has(region.file))
  return places.filter(place => Math.abs(place.lat) <= latitudeLimit && !existing.some(region => coversPlace(region.bbox, place)))
    .sort((a, b) => compare(a.id, b.id))
}

export function availableMaps<T extends MapPlace>(missing: readonly T[], trip: readonly Region[], host: readonly Region[]) {
  const tripFiles = new Set(trip.map(region => region.file))
  const candidates = host.filter(region => !tripFiles.has(region.file))
    .sort((a, b) => Date.parse(b.builtAt) - Date.parse(a.builtAt) || compare(a.name, b.name))
  const selected: { region: Region; places: T[] }[] = []
  let remaining = [...missing]
  while (remaining.length && candidates.length) {
    let best = -1
    let covered: T[] = []
    for (const [index, region] of candidates.entries()) {
      const matches = remaining.filter(place => coversPlace(region.bbox, place))
      if (matches.length > covered.length) { best = index; covered = matches }
    }
    if (best < 0) break
    selected.push({ region: candidates.splice(best, 1)[0], places: covered })
    const ids = new Set(covered.map(place => place.id))
    remaining = remaining.filter(place => !ids.has(place.id))
  }
  return { selected, remaining }
}

function enclosing(points: readonly Coordinates[]): Bounds {
  const bounds: Bounds = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { lng, lat } of points) {
    bounds[0] = Math.min(bounds[0], lng)
    bounds[1] = Math.min(bounds[1], lat)
    bounds[2] = Math.max(bounds[2], lng)
    bounds[3] = Math.max(bounds[3], lat)
  }
  return bounds
}

function padded([west, south, east, north]: Bounds): Bounds {
  const down = (value: number) => Math.floor(value * 10_000) / 10_000
  const up = (value: number) => Math.ceil(value * 10_000) / 10_000
  const lower = Math.max(-latitudeLimit, down(south - marginKm / kmPerDegree))
  const upper = Math.min(latitudeLimit, up(north + marginKm / kmPerDegree))
  const longitudeMargin = marginKm / longitudeScale(Math.max(Math.abs(lower), Math.abs(upper)))
  return [Math.max(-180, down(west - longitudeMargin)), lower, Math.min(180, up(east + longitudeMargin)), upper]
}

function dimensions([west, south, east, north]: Bounds) {
  const nearest = south <= 0 && north >= 0 ? 0 : Math.min(Math.abs(south), Math.abs(north))
  return { width: (east - west) * longitudeScale(nearest), height: (north - south) * kmPerDegree }
}

function withinLimit(bbox: Bounds) {
  const { width, height } = dimensions(bbox)
  return width <= limitKm && height <= limitKm
}

function cut<T extends MapPlace>(places: T[], bbox: Bounds, middle: boolean) {
  const { width, height } = dimensions(bbox)
  const axis = width >= height ? 'lng' : 'lat'
  const sorted = [...places].sort((a, b) => a[axis] - b[axis] || compare(a.id, b.id))
  const center = axis === 'lng' ? (bbox[0] + bbox[2]) / 2 : (bbox[1] + bbox[3]) / 2
  const midpoint = middle ? sorted.findIndex(place => place[axis] >= center) : -1
  let index = midpoint
  if (index <= 0) {
    let gap = -Infinity
    index = 1
    for (let i = 1; i < sorted.length; i++) {
      const current = sorted[i][axis] - sorted[i - 1][axis]
      if (current > gap + 1e-12 || (Math.abs(current - gap) <= 1e-12 &&
          Math.abs(i - sorted.length / 2) < Math.abs(index - sorted.length / 2))) {
        gap = current
        index = i
      }
    }
  }
  return [sorted.slice(0, index), sorted.slice(index)]
}

function connectedPlaces<T extends MapPlace>(places: readonly T[]) {
  const remaining = new Set(places)
  const groups: T[][] = []
  for (const first of remaining) {
    remaining.delete(first)
    const group = [first]
    for (let index = 0; index < group.length; index++) {
      for (const other of remaining) {
        if (distanceMeters(group[index], other) > 15_000) continue
        remaining.delete(other)
        group.push(other)
      }
    }
    groups.push(group)
  }
  return groups
}

const union = (a: Bounds, b: Bounds): Bounds =>
  [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]
const contains = (a: Bounds, b: Bounds) => a[0] <= b[0] && a[1] <= b[1] && a[2] >= b[2] && a[3] >= b[3]
const area = (bbox: Bounds) => { const { width, height } = dimensions(bbox); return width * height }

type Route = RouteLeg & { bounds: Bounds }

function eligibleRoutes(legs: readonly RouteLeg[], options: readonly RouteOption[], places: ReadonlyMap<string, unknown>) {
  const legIds = new Set(legs.filter(leg => places.has(leg.fromPlaceId) && places.has(leg.toPlaceId)).map(leg => leg.id))
  const byLeg = new Map<string, Bounds>()
  for (const option of options) {
    if (!legIds.has(option.legId)) continue
    const points: Coordinates[] = []
    try {
      for (const segment of option.segments) if (segment.polyline) points.push(...decodePolyline(segment.polyline))
    } catch { continue }
    if (!points.length) continue
    const bounds = enclosing(points)
    const previous = byLeg.get(option.legId)
    byLeg.set(option.legId, previous ? union(previous, bounds) : bounds)
  }
  return legs.flatMap(leg => {
    const bounds = byLeg.get(leg.id)
    return bounds && bounds[1] >= -latitudeLimit && bounds[3] <= latitudeLimit ? [{ ...leg, bounds }] : []
  })
}

export function planMapGroups<T extends MapPlace>(places: readonly T[], legs: readonly RouteLeg[] = [],
  options: readonly RouteOption[] = [], tooLarge: readonly Bounds[] = []): MapGroup<T>[] {
  type Group = { places: T[]; bounds: Bounds; routes: Route[] }
  const groupOf = new Map<string, Group>()
  function splitAtLimit(points: T[]) {
    const bounds = enclosing(points)
    const bbox = padded(bounds)
    if (!withinLimit(bbox)) {
      cut(points, bbox, false).forEach(splitAtLimit)
      return
    }
    const group: Group = { places: points, bounds, routes: [] }
    for (const point of points) groupOf.set(point.id, group)
  }
  const eligible = places.filter(place => Math.abs(place.lat) <= latitudeLimit).sort((a, b) => compare(a.id, b.id))
  connectedPlaces(eligible).forEach(splitAtLimit)

  const routes = eligibleRoutes(legs, options, groupOf)
  while (routes.length) {
    const proposals = routes.map(route => {
      const a = groupOf.get(route.fromPlaceId)!, b = groupOf.get(route.toPlaceId)!
      const bounds = union(union(a.bounds, b.bounds), route.bounds)
      return { route, a, b, bounds, area: area(padded(bounds)) }
    }).sort((a, b) => a.area - b.area || compare(a.route.id, b.route.id))
    const { route, a, b, bounds } = proposals[0]
    routes.splice(routes.indexOf(route), 1)
    if (!withinLimit(padded(bounds))) continue
    const merged: Group = a === b
      ? { ...a, bounds, routes: [...a.routes, route] }
      : { places: [...a.places, ...b.places], bounds, routes: [...a.routes, ...b.routes, route] }
    for (const place of merged.places) groupOf.set(place.id, merged)
  }

  function splitTooLarge(group: Group): MapGroup<T>[] {
    const bbox = padded(group.bounds)
    if (!tooLarge.some(failed => contains(bbox, failed))) return [{ places: group.places, bbox }]
    if (group.places.length === 1) return [{ places: group.places, bbox: padded(enclosing(group.places)) }]
    return cut(group.places, bbox, true).flatMap(points => {
      const ids = new Set(points.map(place => place.id))
      const routes = group.routes.filter(route => ids.has(route.fromPlaceId) && ids.has(route.toPlaceId))
      const bounds = routes.reduce((current, route) => union(current, route.bounds), enclosing(points))
      return splitTooLarge({ places: points, bounds, routes })
    })
  }

  return [...new Set(groupOf.values())].flatMap(splitTooLarge)
    .map(group => ({ ...group, places: group.places.sort((a, b) => compare(a.id, b.id)) }))
    .sort((a, b) => compare(a.places[0].id, b.places[0].id))
}

export function planOfflineMaps<T extends MapPlace>(places: readonly T[], trip: readonly Region[], host: readonly Region[],
  legs: readonly RouteLeg[] = [], options: readonly RouteOption[] = [], tooLarge: readonly Bounds[] = []) {
  const missing = missingMapPlaces(places, trip, host)
  const { selected, remaining } = availableMaps(missing, trip, host)
  const groups = planMapGroups(remaining, legs, options, tooLarge)
  const hostFiles = new Set(host.map(region => region.file))
  const totalMaps = trip.filter(region => hostFiles.has(region.file)).length + selected.length + groups.length
  return { missing, selected, groups, totalMaps }
}
