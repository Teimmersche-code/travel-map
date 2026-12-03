import { LngLatBounds, Marker, type Map } from 'maplibre-gl'
import { useEffect, useEffectEvent, useMemo, useRef } from 'react'
import type { PlaceEntry } from '../places/data'
import type { PlaceGroup } from '../places/itinerary'
import type { Coordinates } from '../places/google-maps'
import { fitTopPadding, measureSafeAreaBottom } from './fit-padding'

export type MapFocus = { place: Coordinates } | { route: Coordinates[] }

const motion = () => !matchMedia('(prefers-reduced-motion: reduce)').matches
const lat = (value: number) => Math.max(-85.051129, Math.min(85.051129, value))

function visiblePlaces(groups: PlaceGroup[]) {
  const visible = new globalThis.Map<string, { place: PlaceEntry, number?: number, color?: string, candidate: boolean }>()
  for (const group of groups) for (const row of group.rows) {
    if (!visible.has(row.place.id)) visible.set(row.place.id, { ...row, color: group.day?.color, candidate: group.kind === 'candidates' })
  }
  return [...visible.values()]
}

export function frameMap(map: Map, places: Coordinates[]) {
  const container = map.getContainer()
  const { clientWidth, clientHeight } = container
  const animate = motion()
  if (!places.length) {
    const zoom = Math.log2(Math.max(128, Math.min(clientWidth, clientHeight * 2)) / 540)
    map.easeTo({ center: [0, 0], zoom: Math.max(-2, Math.min(1, zoom)), bearing: 0, pitch: 0, animate })
    return
  }
  if (places.length === 1) {
    const [place] = places
    map.easeTo({ center: [place.lng, lat(place.lat)], zoom: 15, offset: [0, -16], animate })
    return
  }
  // Cut the circle at its largest gap so points across the date line can fit together.
  const longitudes = places.map(place => place.lng).sort((a, b) => a - b)
  let gap = -1
  let west = longitudes[0]
  for (let i = 0; i < longitudes.length; i++) {
    const next = longitudes[i + 1] ?? longitudes[0] + 360
    if (next - longitudes[i] > gap) {
      gap = next - longitudes[i]
      west = longitudes[(i + 1) % longitudes.length]
    }
  }
  const bounds = new LngLatBounds()
  for (const place of places) bounds.extend([place.lng < west ? place.lng + 360 : place.lng, lat(place.lat)])
  const horizontal = Math.min(46, clientWidth / 6)
  const vertical = Math.min(46, clientHeight / 6)
  const top = fitTopPadding(vertical, container.getBoundingClientRect(), measureSafeAreaBottom(container.ownerDocument))
  map.fitBounds(bounds, { padding: { left: horizontal, right: horizontal, top, bottom: vertical * 1.4 },
    maxZoom: 15, duration: animate ? 500 : 0 })
}

export function TripMarkers({ map, groups, filter, focus, selected, picking, select }: {
  map: Map, groups: PlaceGroup[], filter: string, focus?: MapFocus, selected?: string,
  picking: boolean, select: (place: PlaceEntry) => void,
}) {
  const camera = useRef<{ filter: string, populated: boolean }>(null)
  const lastFocus = useRef<MapFocus>(undefined)
  const markerButtons = useRef(new globalThis.Map<string, HTMLButtonElement>())
  const selectPlace = useEffectEvent(select)
  const items = useMemo(() => visiblePlaces(groups), [groups])

  useEffect(() => {
    if (picking) return
    const next = { filter, populated: items.length > 0 }
    const previous = camera.current
    camera.current = next
    if (!previous || previous.filter !== filter || previous.populated !== next.populated) {
      map.resize()
      frameMap(map, items.map(item => item.place))
    }
    if (focus && lastFocus.current !== focus) {
      lastFocus.current = focus
      map.resize()
      if ('route' in focus) { frameMap(map, focus.route); return }
      const { place } = focus
      const zoom = items.length === 1 ? 15 : Math.max(map.getZoom(), 15)
      const options = { center: [place.lng, lat(place.lat)] as [number, number], zoom }
      if (motion()) map.flyTo({ ...options, speed: 1.3 })
      else map.jumpTo(options)
    }
  }, [filter, focus, items, map, picking])

  useEffect(() => {
    if (picking) return
    const markers = items.map(({ place, number, color, candidate }) => {
      const element = document.createElement('button')
      element.type = 'button'
      element.className = 'trip-marker'
      if (candidate) {
        element.classList.add('candidate-marker')
      } else if (place.category === 'lodging') {
        element.classList.add('lodging-marker')
      } else if (number !== undefined) {
        element.textContent = String(number)
        element.style.setProperty('--marker-color', color ?? '#52605b')
      }
      element.setAttribute('aria-label', place.name)
      markerButtons.current.set(place.id, element)
      element.addEventListener('click', event => { event.stopPropagation(); selectPlace(place) })
      return new Marker({ element, draggable: false }).setLngLat([place.lng, lat(place.lat)]).addTo(map)
    })
    return () => {
      markers.forEach(marker => marker.remove())
      markerButtons.current.clear()
    }
  }, [items, map, picking])
  useEffect(() => {
    for (const [id, button] of markerButtons.current) button.setAttribute('aria-pressed', String(id === selected))
  }, [items, map, picking, selected])
  return null
}
