import { useEffect, useEffectEvent, useMemo, useSyncExternalStore } from 'react'
import type { GeoJSONSource, LayerSpecification, Map, MapMouseEvent } from 'maplibre-gl'
import { modeIcons } from '../legs/route-view'
import { routeFeatures, type RouteMapEntry } from './route-features'
import { ROUTE_NAME_MIN_ZOOM } from './style-config'
import { getRouteTextSize, subscribeFontSize } from '../ui/font-size'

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
    layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-offset': [0, -.75],
      'symbol-sort-key': ['get', 'order'] },
    paint: labelPaint,
  },
  {
    id: 'trip-route-time-icon', type: 'symbol', source: sourceId,
    filter: ['all', ['==', ['get', 'kind'], 'label'], ['!=', ['get', 'icon'], '']],
    layout: {
      'icon-image': ['get', 'icon'], 'icon-anchor': 'right', 'icon-size': .85,
      'icon-offset': ['interpolate', ['linear'], ['get', 'labelOffset'], -12, ['literal', [-1, -168]], 12, ['literal', [-1, 168]]],
      'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-anchor': 'left',
      'text-offset': ['interpolate', ['linear'], ['get', 'labelOffset'], -12, ['literal', [.12, -12]], 12, ['literal', [.12, 12]]],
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

export function TripRoutes({ map, routes, disabled, select }: {
  map: Map; routes: RouteMapEntry[]; disabled: boolean; select: (id: string) => void;
}) {
  const features = useMemo(() => routeFeatures(routes), [routes])
  const textSize = useSyncExternalStore(subscribeFontSize, getRouteTextSize)
  const install = useEffectEvent(() => {
    if (map.getSource(sourceId)) return
    addModeImages(map)
    map.addSource(sourceId, { type: 'geojson', data: features })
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
    if (map.isStyleLoaded()) onLoad()
    map.on('style.load', onLoad)
    map.on('idle', onLoad)
    map.on('click', onClick)
    return () => {
      map.off('style.load', onLoad)
      map.off('idle', onLoad)
      map.off('click', onClick)
    }
  }, [map])
  useEffect(() => { map.getSource<GeoJSONSource>(sourceId)?.setData(features) }, [map, features])
  useEffect(() => { scaleTimeLabels(map, textSize) }, [map, textSize])
  return null
}
