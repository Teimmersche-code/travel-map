import { initialBasemap, monitorBasemap } from './offline-basemap'
import { Map } from 'maplibre-gl'
import { useEffect, useRef } from 'react'
import 'maplibre-gl/dist/maplibre-gl.css'
import { buildStyle } from './style'

const attribution = [
  '<a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a>',
  '<a href="https://openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a>',
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>',
].join(' · ')

export default function TravelMap({ onReady, itinerary = false }: { onReady?: (map: Map) => void, itinerary?: boolean }) {
  const container = useRef<HTMLElement>(null)

  useEffect(() => {
    const element = container.current!
    const map = new Map({
      container: element,
      style: buildStyle(initialBasemap()),
      center: [0, 0],
      zoom: 0,
      minZoom: -2,
      hash: itinerary ? false : 'map',
      attributionControl: { compact: false, customAttribution: attribution },
    })
    const stopBasemap = monitorBasemap(map)
    map.once('idle', () => element.setAttribute('aria-busy', 'false'))
    const observer = new ResizeObserver(() => map.resize())
    observer.observe(element)
    onReady?.(map)
    return () => { stopBasemap(); observer.disconnect(); map.remove() }
  }, [onReady, itinerary])

  const Element = itinerary ? 'section' : 'main'
  return <Element ref={container} className="map" aria-label="GuideMap" aria-busy="true" />
}
