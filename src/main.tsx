import { Map } from 'maplibre-gl'
import { useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import 'maplibre-gl/dist/maplibre-gl.css'
import { buildStyle } from './map/style.ts'
import './app.css'
import './firebase/client'

const attribution = [
  '<a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a>',
  '<a href="https://openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a>',
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>',
].join(' · ')

function TravelMap() {
  const container = useRef<HTMLElement>(null)

  useEffect(() => {
    const element = container.current!
    const map = new Map({
      container: element,
      style: buildStyle(),
      center: [13.0440, 47.7995],
      zoom: 15,
      hash: 'map',
      attributionControl: { compact: false, customAttribution: attribution },
    })
    map.once('idle', () => element.setAttribute('aria-busy', 'false'))
    return () => map.remove()
  }, [])

  return <main ref={container} className="map" aria-label="旅遊地圖" aria-busy="true" />
}

createRoot(document.getElementById('root')!).render(<TravelMap />)
