import type { Feature, FeatureCollection, LineString, Point } from 'geojson'
import type { Segment } from '../model'
import type { LegEntry, OptionEntry } from '../legs/data'
import type { TransitOption } from '../legs/journeys'
import { draftLabel, optionLetter, optionMode, primaryOption, routeDuration, routeMetrics, routePoints } from '../legs/route-view.ts'
import { distanceMeters, type Coordinates } from '../places/google-maps.ts'
import { routeColors } from './style-config.ts'

export type RouteMapEntry = {
  leg: LegEntry; from: Coordinates; to: Coordinates; options: OptionEntry[]; expanded: boolean; previews: TransitOption[];
}
type Properties = {
  legId: string; kind: 'draft' | 'confirmed' | 'preview' | 'label'; color?: string;
  line?: string; offset?: number; label?: string; icon?: string; labelOffset?: number; order?: number;
}

export function visibleRoutes<T extends Pick<LegEntry, 'fromPlaceId' | 'toPlaceId'>>(
  legs: readonly T[], places: ReadonlySet<string>, showAll: boolean, selected?: string,
) {
  return legs.filter(leg => places.has(leg.fromPlaceId) && places.has(leg.toPlaceId) &&
    (showAll || leg.fromPlaceId === selected || leg.toPlaceId === selected))
}

function midpoint(paths: Coordinates[][]): Point['coordinates'] {
  const edges = paths.flatMap(path => path.slice(1).map((to, index) => {
    const from = path[index]
    return { from, to, distance: distanceMeters(from, to) }
  }))
  let remaining = edges.reduce((sum, edge) => sum + edge.distance, 0) / 2
  for (const { from, to, distance } of edges) {
    if (distance && remaining <= distance) {
      const ratio = remaining / distance
      const longitudeDelta = ((to.lng - from.lng + 540) % 360) - 180
      return [((from.lng + ratio * longitudeDelta + 540) % 360) - 180, from.lat + (to.lat - from.lat) * ratio]
    }
    remaining -= distance
  }
  return [paths[0][0].lng, paths[0][0].lat]
}

export function routeFeatures(entries: readonly RouteMapEntry[]): FeatureCollection<LineString | Point, Properties> {
  const features: Feature<LineString | Point, Properties>[] = []
  for (const { leg, from, to, options, expanded, previews } of entries) {
    const legId = leg.id
    const primary = primaryOption(leg, options)
    function label(paths: Coordinates[][], text: string, mode: Segment['mode'] | undefined, labelOffset: number, order: number) {
      if (!text) return
      features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: midpoint(paths) },
        properties: { legId, kind: 'label', label: text, icon: mode ? 'route-icon-' + mode : '', labelOffset, order } })
    }
    function draw(path: Coordinates[], properties: Omit<Properties, 'legId'>) {
      features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: path.map(({ lng, lat }) => [lng, lat]) },
        properties: { legId, ...properties } })
    }
    function drawSegments(segments: Segment[], kind: 'confirmed' | 'preview', offset: number, manual = false) {
      const paths: Coordinates[][] = []
      for (const segment of segments) {
        const path = routePoints(segment.polyline)
        if (path.length < 2) continue
        paths.push(path)
        draw(path, { kind, offset, color: routeColors[manual ? 'manual' : segment.mode],
          line: segment.mode === 'walk' ? '' : segment.line ?? '' })
      }
      return paths.length ? paths : [[from, to]]
    }
    if (!primary) {
      const walking = leg.draftKind === 'walk'
      const path = walking ? routePoints(leg.draftPolyline) : []
      const line = path.length >= 2 ? path : [from, to]
      draw(line, { kind: 'draft', color: routeColors.walk })
      label([line], draftLabel(leg, from, to), walking ? 'walk' : undefined, 0, expanded ? 0 : 2)
    } else {
      const visible = expanded ? options : [primary]
      for (const [index, option] of visible.entries()) {
        const shift = expanded ? index - (visible.length - 1) / 2 : 0
        const paths = drawSegments(option.segments, 'confirmed', shift * 4, option.kind === 'manual')
        const name = expanded ? optionLetter(index) + ' ' : ''
        const text = option.id === primary.id ? routeMetrics(option.durationMin, option.distanceM) : routeDuration(option.durationMin)
        label(paths, (name + text).trim(), optionMode(option), shift * 1.7, option.id === primary.id ? 0 : 1)
      }
    }
    for (const [index, option] of previews.entries()) {
      drawSegments(option.segments, 'preview', (index - (previews.length - 1) / 2) * 4)
    }
  }
  return { type: 'FeatureCollection', features }
}
