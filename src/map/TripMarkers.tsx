import { LngLatBounds, Marker, type Map, type PaddingOptions } from 'maplibre-gl'
import { useEffect, useEffectEvent, useMemo, useRef, type RefObject } from 'react'
import type { PlaceEntry } from '../places/data'
import type { PlaceGroup } from '../places/itinerary'
import type { Coordinates } from '../places/google-maps'
import { fitTopPadding, measureSafeAreaBottom, tripFitPadding } from './fit-padding'
import type { PanelHeight } from '../trips/TripPanel'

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

const paddedCenter = (padding: PaddingOptions): [number, number] => [
  ((padding.left ?? 0) - (padding.right ?? 0)) / 2, ((padding.top ?? 0) - (padding.bottom ?? 0)) / 2,
]

export function frameMap(map: Map, places: Coordinates[], padding?: PaddingOptions) {
  const container = map.getContainer()
  const { clientWidth, clientHeight } = container
  const animate = motion()
  if (!places.length) {
    const visibleHeight = clientHeight - (padding?.top ?? 0) - (padding?.bottom ?? 0)
    const zoom = Math.log2(Math.max(128, Math.min(clientWidth, visibleHeight * 2)) / 540)
    map.easeTo({ center: [0, 0], zoom: Math.max(-2, Math.min(1, zoom)), bearing: 0, pitch: 0, animate,
      offset: padding && paddedCenter(padding) })
    return
  }
  if (places.length === 1) {
    const [place] = places
    map.easeTo({ center: [place.lng, lat(place.lat)], zoom: 15, offset: padding ? paddedCenter(padding) : [0, -16], animate })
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
  map.fitBounds(bounds, { padding: padding ?? { left: horizontal, right: horizontal,
    top: fitTopPadding(vertical, container.getBoundingClientRect(), measureSafeAreaBottom(container.ownerDocument)), bottom: vertical * 1.4 },
    maxZoom: 15, duration: animate ? 500 : 0 })
}

export function TripMarkers({ map, groups, filter, focus, selected, picking, select, panel, panelHeight }: {
  map: Map, groups: PlaceGroup[], filter: string, focus?: MapFocus, selected?: string,
  picking: boolean, select: (place: PlaceEntry) => void,
  panel: RefObject<HTMLElement | null>, panelHeight: PanelHeight,
}) {
  const camera = useRef<{ filter: string; populated: boolean; panelHeight: PanelHeight }>(null)
  const lastFocus = useRef<MapFocus>(undefined)
  const manuallyMoved = useRef(false)
  const markerButtons = useRef(new globalThis.Map<string, HTMLButtonElement>())
  const selectPlace = useEffectEvent(select)
  const items = useMemo(() => visiblePlaces(groups), [groups])

  const fit = useEffectEvent((target?: MapFocus) => {
    const bounds = map.getContainer().getBoundingClientRect()
    const panelBounds = panel.current?.getBoundingClientRect()
    const root = panel.current?.parentElement
    const headerBounds = root?.querySelector('.trip-heading')?.getBoundingClientRect()
    const controlBounds = root?.querySelector('.trip-route-toggle')?.getBoundingClientRect()
    const padding = panelBounds && headerBounds ? tripFitPadding(bounds, headerBounds, panelBounds, controlBounds) : undefined
    if (!target || 'route' in target) { frameMap(map, target?.route ?? items.map(item => item.place), padding); return }
    const { place } = target
    const zoom = items.length === 1 ? 15 : Math.max(map.getZoom(), 15)
    map.flyTo({ center: [place.lng, lat(place.lat)], zoom, offset: padding && paddedCenter(padding), speed: 1.3, animate: motion() })
  })
  useEffect(() => {
    const markManual = (event: { originalEvent?: Event }) => {
      if (event.originalEvent) manuallyMoved.current = true
    }
    map.on('movestart', markManual)
    return () => { map.off('movestart', markManual) }
  }, [map])
  useEffect(() => {
    if (picking) return
    const next = { filter, populated: items.length > 0, panelHeight }
    const previous = camera.current
    camera.current = next
    const newFocus = focus && lastFocus.current !== focus
    if (newFocus || !previous || previous.filter !== filter || previous.populated !== next.populated) {
      manuallyMoved.current = false
      lastFocus.current = focus
      map.resize()
      fit(newFocus ? focus : undefined)
    } else if (previous.panelHeight !== panelHeight && !manuallyMoved.current) {
      fit(lastFocus.current)
    }
  }, [filter, focus, items, map, panelHeight, picking])
  useEffect(() => {
    const resize = () => { if (!picking && !manuallyMoved.current) fit(lastFocus.current) }
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [picking])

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
        if (color) element.style.setProperty('--marker-color', color)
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
