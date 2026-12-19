import { useEffect, useEffectEvent, useMemo, useSyncExternalStore } from 'react'
import type { GeoJSONSource, LayerSpecification, Map, MapMouseEvent } from 'maplibre-gl'
import { modeIcons } from '../legs/route-view'
import { routeFeatures, type RouteMapEntry } from './route-features'
import { ROUTE_NAME_MIN_ZOOM } from './style-config'
import { getRouteTextSize, subscribeFontSize } from '../ui/font-size'
import type { PlaceGroup } from '../places/itinerary'

const sourceId = 'trip-routes'
const labelPaint = { 'text-color': '#24231f', 'text-halo-color': '#ffffff', 'text-halo-width': 1.7 }
const interactive = ['trip-route-hit', 'trip-route-time', 'trip-route-time-icon', 'trip-route-name']
const timeLayers = ['trip-route-time', 'trip-route-time-icon']

function scaleTimeLabels(map: Map, textSize: number) {
  for (const layer of timeLayers) if (map.getLayer(layer)) map.setLayoutProperty(layer, 'text-size', textSize)
}

const layers: LayerSpecification[] = [
  {
    id: 'trip-route-draft', type: 'line', source: sourceId, filter: ['==', ['get', 'kind'], 'draft'],
    layout: { 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-dasharray': [2, 1.6] },
  },
  {
    id: 'trip-route-confirmed', type: 'line', source: sourceId, filter: ['==', ['get', 'kind'], 'confirmed'],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-offset': ['get', 'offset'] },
  },
  {
    id: 'trip-route-preview', type: 'line', source: sourceId, filter: ['==', ['get', 'kind'], 'preview'],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 6, 'line-opacity': .44, 'line-offset': ['get', 'offset'] },
  },
  {
    id: 'trip-route-hit', type: 'line', source: sourceId,
    filter: ['in', ['get', 'kind'], ['literal', ['draft', 'confirmed']]],
    paint: { 'line-width': 18, 'line-opacity': 0, 'line-offset': ['coalesce', ['get', 'offset'], 0] },
  },
  {
    id: 'trip-route-name', type: 'symbol', source: sourceId, minzoom: ROUTE_NAME_MIN_ZOOM,
    filter: ['all', ['==', ['get', 'kind'], 'confirmed'], ['!=', ['get', 'line'], '']],
    layout: { 'symbol-placement': 'line', 'symbol-spacing': 200, 'text-field': ['get', 'line'],
      'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, -.65] },
    paint: { ...labelPaint, 'text-color': ['get', 'color'] },
  },
  {
    id: 'trip-route-time', type: 'symbol', source: sourceId,
    filter: ['all', ['==', ['get', 'kind'], 'label'], ['==', ['get', 'icon'], '']],
    layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12,
      'symbol-sort-key': ['get', 'order'] },
    paint: labelPaint,
  },
  {
    id: 'trip-route-time-icon', type: 'symbol', source: sourceId,
    filter: ['all', ['==', ['get', 'kind'], 'label'], ['!=', ['get', 'icon'], '']],
    layout: {
      'icon-image': ['get', 'icon'], 'icon-anchor': 'right', 'icon-size': .85,
      'icon-offset': [-1, 0],
      'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-anchor': 'left',
      'text-offset': [.12, 0],
      'symbol-sort-key': ['get', 'order'],
    },
    paint: labelPaint,
  },
]

function addModeImages(map: Map) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 40
  const context = canvas.getContext('2d')!
  context.font = '30px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  for (const [mode, emoji] of Object.entries(modeIcons)) {
    const id = 'route-icon-' + mode
    if (map.hasImage(id)) continue
    context.clearRect(0, 0, 40, 40)
    context.fillText(emoji, 20, 20)
    map.addImage(id, context.getImageData(0, 0, 40, 40), { pixelRatio: 2 })
  }
}

function positionLabels(map: Map, features: ReturnType<typeof routeFeatures>, groups: PlaceGroup[], textSize: number) {
  const markers = groups.flatMap(group => group.rows.map(({ place }) => map.project([place.lng, place.lat])))
  const { clientWidth, clientHeight } = map.getContainer()
  const height = Math.max(18, textSize * 1.35)
  return { ...features, features: features.features.map(feature => {
    if (feature.geometry.type !== 'Point' || !feature.properties.label) return feature
    const [lng, lat] = feature.geometry.coordinates
    const anchor = map.project([lng, lat])
    const icon = !!feature.properties.icon
    const width = Array.from(feature.properties.label).reduce((sum, char) =>
      sum + (/^[\x00-\x7f]$/.test(char) ? textSize * .63 : textSize), 4)
    const left = icon ? 20 : width / 2
    const right = icon ? width + 3 : width / 2
    const offset = (feature.properties.labelOffset ?? 0) * Math.max(14, textSize * 1.25)
    const choices = offset ? [offset, offset + Math.sign(offset) * 25, -offset, offset + Math.sign(offset) * 48]
      : [-17, 20, -34, 34, -47, 47, -62, 65]
    const positions = choices.flatMap(dy => [0, -26, 26].map(dx => ({ dx, dy })))
    for (const { dx, dy } of positions) {
      const x = Math.max(left + 5, Math.min(clientWidth - right - 5, anchor.x + dx))
      const y = anchor.y + dy
      // Keep an off-screen connection off-screen and let MapLibre handle label-to-label collisions.
      if (Math.abs(anchor.x - x) > 40 || y < height / 2 || y > clientHeight - height / 2) continue
      if (markers.some(marker => marker.x + 17 > x - left && marker.x - 17 < x + right && Math.abs(marker.y - y) < 17 + height / 2)) continue
      return { ...feature, geometry: { type: 'Point' as const, coordinates: map.unproject([x, y]).toArray() } }
    }
    return undefined
  }).filter(feature => feature !== undefined) }
}

export function TripRoutes({ map, routes, groups, disabled, select }: {
  map: Map; routes: RouteMapEntry[]; groups: PlaceGroup[]; disabled: boolean; select: (id: string) => void;
}) {
  const features = useMemo(() => routeFeatures(routes), [routes])
  const textSize = useSyncExternalStore(subscribeFontSize, getRouteTextSize)
  const updateLabels = useEffectEvent(() => {
    map.getSource<GeoJSONSource>(sourceId)?.setData(positionLabels(map, features, groups, textSize))
  })
  const install = useEffectEvent(() => {
    if (map.getSource(sourceId)) return
    addModeImages(map)
    map.addSource(sourceId, { type: 'geojson', data: positionLabels(map, features, groups, textSize) })
    for (const layer of layers) map.addLayer(layer)
    scaleTimeLabels(map, textSize)
  })
  const handleClick = useEffectEvent((event: MapMouseEvent) => {
    if (disabled || !map.getLayer(interactive[0])) return
    const [feature] = map.queryRenderedFeatures(event.point, { layers: interactive })
    if (typeof feature?.properties.legId === 'string') select(feature.properties.legId)
  })
  useEffect(() => {
    const onLoad = () => install()
    const onClick = (event: MapMouseEvent) => handleClick(event)
    const onMoveEnd = () => updateLabels()
    if (map.isStyleLoaded()) onLoad()
    map.on('style.load', onLoad)
    map.on('idle', onLoad)
    map.on('click', onClick)
    map.on('moveend', onMoveEnd)
    return () => {
      map.off('style.load', onLoad)
      map.off('idle', onLoad)
      map.off('click', onClick)
      map.off('moveend', onMoveEnd)
    }
  }, [map])
  useEffect(() => { updateLabels() }, [map, features, groups, textSize])
  useEffect(() => { scaleTimeLabels(map, textSize) }, [map, textSize])
  return null
}
