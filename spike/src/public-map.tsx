import { useEffect, useRef } from 'react'
import maplibregl from 'maplibre-gl'
import type { FeatureCollection, LineString } from 'geojson'
import { basemapStyle, salzburg } from './basemap'

export type Point = [lng: number, lat: number]
export type View = { center: Point, zoom: number }
const sourceId = 'spike-route'
const emptyRoute: FeatureCollection<LineString> = { type: 'FeatureCollection', features: [] }

export function PublicMap({ route, point, onView }: {
  route?: FeatureCollection<LineString>
  point?: Point
  onView?: (view: View) => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map>(null)
  const marker = useRef<maplibregl.Marker>(null)
  const latest = useRef({ route, point, onView })
  latest.current = { route, point, onView }

  useEffect(() => {
    if (!container.current) return
    let instance: maplibregl.Map
    try {
      instance = new maplibregl.Map({
        container: container.current, style: basemapStyle(), center: salzburg, zoom: 12,
        attributionControl: false
      })
    } catch {
      container.current.textContent = '此瀏覽器無法顯示底圖'
      return
    }
    map.current = instance
    instance.addControl(new maplibregl.NavigationControl({ showCompass: false }))
    instance.on('moveend', () => {
      const { lng, lat } = instance.getCenter()
      latest.current.onView?.({ center: [lng, lat], zoom: instance.getZoom() })
    })
    instance.on('load', () => {
      instance.addSource(sourceId, { type: 'geojson', data: emptyRoute })
      instance.addLayer({ id: sourceId, type: 'line', source: sourceId, paint: {
        'line-color': ['match', ['get', 'mode'], 'WALK', '#875a26', '#236394'], 'line-width': 5
      } })
      if (latest.current.route) drawRoute(instance, latest.current.route)
    })
    return () => {
      marker.current?.remove()
      marker.current = null
      map.current = null
      instance.remove()
    }
  }, [])

  useEffect(() => {
    if (route && map.current?.getSource(sourceId)) drawRoute(map.current, route)
  }, [route])

  useEffect(() => {
    const instance = map.current
    if (!point || !instance) return
    marker.current?.remove()
    marker.current = new maplibregl.Marker().setLngLat(point).addTo(instance)
    instance.jumpTo({ center: point, zoom: 16 })
  }, [point])

  return <div ref={container} className="map" aria-label="測試地圖"/>
}

function drawRoute(map: maplibregl.Map, route: FeatureCollection<LineString>) {
  map.getSource<maplibregl.GeoJSONSource>(sourceId)?.setData(route)
  const bounds = new maplibregl.LngLatBounds()
  for (const feature of route.features) {
    for (const coordinate of feature.geometry.coordinates) bounds.extend([coordinate[0], coordinate[1]])
  }
  if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 30, maxZoom: 15, duration: 0 })
}
