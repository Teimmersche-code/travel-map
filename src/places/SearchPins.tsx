import { LngLatBounds, Marker, type Map } from 'maplibre-gl'
import { useEffect } from 'react'
import type { LocationResult } from './search'

export function SearchPins({ map, rows, selected, camera, choose }: {
  map: Map; rows: LocationResult[]; selected: number; camera: { showAll: boolean }; choose: (index: number) => void
}) {
  useEffect(() => {
    const markers = rows.map((place, index) => {
      const element = document.createElement('button')
      element.className = 'search-pin'
      element.textContent = String(index + 1)
      element.setAttribute('aria-label', `圖釘 ${index + 1} · ${place.name || place.source}`)
      element.setAttribute('aria-pressed', String(index === selected))
      element.onclick = () => choose(index)
      return new Marker({ element }).setLngLat([place.lng, place.lat]).addTo(map)
    })
    return () => markers.forEach(marker => marker.remove())
  }, [map, rows, selected, choose])
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      map.stop().resize()
      if (rows.length > 1 && camera.showAll) {
        const bounds = new LngLatBounds()
        const origin = rows[0].lng
        for (const place of rows) {
          const lng = place.lng + 360 * Math.round((origin - place.lng) / 360)
          bounds.extend([lng, place.lat])
        }
        map.fitBounds(bounds, { padding: 40, maxZoom: 17, duration: 0 })
      } else {
        const point = rows[selected]
        map.jumpTo({ center: [point.lng, point.lat], zoom: 17 })
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [map, rows, selected, camera])
  return null
}
