import { LngLatBounds, Marker, type Map, type PaddingOptions } from 'maplibre-gl'
import { useEffect, useEffectEvent, useMemo, useRef, type RefObject } from 'react'
import type { PlaceEntry } from '../places/data'
import { mapFrame, type PlaceGroup } from '../places/itinerary'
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
  return [...visible.values()].sort((a, b) => b.place.lat - a.place.lat)
}

const categoryPaths: Record<PlaceEntry['category'], string> = {
  sight: 'M1.5 6 8 2l6.5 4H1.5ZM3 13.5h10M4 6v7.5M8 6v7.5M12 6v7.5',
  food: 'M2.5 2v4a2.25 2.25 0 0 0 4.5 0V2M4.75 2v12M12 14V2c-1.75 1.2-2.5 3.2-2.5 6H12',
  cafe: 'M2.5 5h9v4a3 3 0 0 1-3 3h-3a3 3 0 0 1-3-3V5ZM11.5 5.5h1a1.75 1.75 0 1 1 0 3.5h-1M1.5 14h11M5.5 1.75v1M8.5 1.75v1',
  shop: 'M3 5h10l1 9H2l1-9ZM5.5 6.5V4a2.5 2.5 0 0 1 5 0v2.5',
  station: 'M5 2h6a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM3 7.5h10M5.5 9.75h.1m4.8 0h.1M5.5 12l-2 2.25M10.5 12l2 2.25',
  other: 'M3.5 8h.1M8 8h.1m4.3 0h.1',
  lodging: 'M1.75 7.5 8 2l6.25 5.5M3.5 6v7.5h9V6M6.75 13.5v-4h2.5v4',
}

function markerFace({ place, number, color, candidate }: ReturnType<typeof visiblePlaces>[number]) {
  const face = document.createElement('span')
  const lodging = place.category === 'lodging'
  face.className = 'trip-marker-face'
  face.setAttribute('aria-hidden', 'true')
  face.classList.toggle('is-lodging', lodging)
  face.classList.toggle('is-candidate', candidate)
  const outline = lodging ? '<rect x=".85" y=".85" width="22.3" height="22.3" rx="5.15"/>' : '<circle cx="12" cy="12" r="11.15"/>'
  const pin = lodging ?
    'M6 .85h12A5.15 5.15 0 0 1 23.15 6v12A5.15 5.15 0 0 1 18 23.15h-1.5L12 28l-4.5-4.85H6A5.15 5.15 0 0 1 .85 18V6A5.15 5.15 0 0 1 6 .85Z' :
    'M12 .85A11.15 11.15 0 0 1 19.35 20.38L12 28l-7.35-7.62A11.15 11.15 0 0 1 12 .85Z'
  face.innerHTML = `<svg class="trip-marker-outline" viewBox="0 0 24 24">${outline}<path class="trip-marker-pin" d="${pin}"/></svg>`
  if (lodging || candidate) {
    face.insertAdjacentHTML('beforeend', `<svg class="trip-marker-symbol" viewBox="0 0 16 16"><path d="${categoryPaths[place.category] ?? categoryPaths.other}"/></svg>`)
  } else {
    if (color) face.style.setProperty('--marker-color', color)
    const label = document.createElement('span')
    label.textContent = String(number ?? '')
    face.append(label)
  }
  return face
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

export function TripMarkers({ map, groups, places, filter, focus, selected, picking, select, panel, panelHeight }: {
  map: Map, groups: PlaceGroup[], places: PlaceEntry[], filter: string, focus?: MapFocus, selected?: string,
  picking: boolean, select: (place: PlaceEntry) => void,
  panel: RefObject<HTMLElement | null>, panelHeight: PanelHeight,
}) {
  const camera = useRef<{ filter: string; scope: ReturnType<typeof mapFrame>['scope']; panelHeight: PanelHeight }>(null)
  const lastFocus = useRef<MapFocus>(undefined)
  const manuallyMoved = useRef(false)
  const markerElements = useRef(new globalThis.Map<string, { marker: Marker; face: HTMLElement; stack: number }>())
  const selectPlace = useEffectEvent(select)
  const items = useMemo(() => visiblePlaces(groups), [groups])
  const { scope, points } = useMemo(() => mapFrame(items, places), [items, places])

  const fit = useEffectEvent((target?: MapFocus) => {
    const container = map.getContainer()
    const bounds = container.getBoundingClientRect()
    const panelBounds = panel.current?.getBoundingClientRect()
    const root = panel.current?.parentElement
    const headerBounds = root?.querySelector('.trip-heading')?.getBoundingClientRect()
    const controlBounds = root?.querySelector('.trip-route-toggle')?.getBoundingClientRect()
    const padding = panelBounds && headerBounds ? tripFitPadding(bounds, headerBounds, panelBounds, controlBounds,
      measureSafeAreaBottom(container.ownerDocument, '--content-top')) : undefined
    if (!target || 'route' in target) {
      frameMap(map, target?.route ?? points, padding)
      return
    }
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
    const previous = camera.current
    camera.current = { filter, scope, panelHeight }
    const newFocus = focus && lastFocus.current !== focus
    if (newFocus || !previous || previous.filter !== filter || previous.scope !== scope) {
      manuallyMoved.current = false
      lastFocus.current = focus
      map.resize()
      fit(newFocus ? focus : undefined)
    } else if (previous.panelHeight !== panelHeight && !manuallyMoved.current) {
      fit(lastFocus.current)
    }
  }, [filter, focus, scope, map, panelHeight, picking])
  useEffect(() => {
    const resize = () => { if (!picking && !manuallyMoved.current) fit(lastFocus.current) }
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [picking])

  useEffect(() => {
    if (picking) return
    const container = map.getContainer()
    const setScale = () => container.toggleAttribute('data-compact-markers', map.getZoom() <= 12)
    setScale()
    map.on('zoom', setScale)
    const markers = items.map((item, index) => {
      const { place } = item
      const element = document.createElement('button')
      element.type = 'button'
      element.className = 'trip-marker'
      const face = markerFace(item)
      element.append(face)
      element.setAttribute('aria-label', place.name)
      element.addEventListener('click', event => { event.stopPropagation(); selectPlace(place) })
      const marker = new Marker({ element, draggable: false }).setLngLat([place.lng, lat(place.lat)]).addTo(map)
      const stack = index + 1 + (place.category === 'lodging' ? items.length : 0)
      markerElements.current.set(place.id, { marker, face, stack })
      return marker
    })
    return () => {
      map.off('zoom', setScale)
      container.removeAttribute('data-compact-markers')
      markers.forEach(marker => marker.remove())
      markerElements.current.clear()
    }
  }, [items, map, picking])
  useEffect(() => {
    const entries = markerElements.current
    for (const [id, { marker, stack }] of entries) {
      const element = marker.getElement()
      element.setAttribute('aria-pressed', String(id === selected))
      element.style.zIndex = String(stack + (id === selected ? 2 * entries.size : 0))
      if (id !== selected) marker.setOffset([0, 0])
    }
    const active = selected && entries.get(selected)
    if (!active) return
    // The SVG face is centered on y=12, and the pin ends at y=28.
    const alignTip = () => active.marker.setOffset([0, -active.face.getBoundingClientRect().height * 16 / 24])
    alignTip()
    const observer = new ResizeObserver(alignTip)
    observer.observe(active.face)
    return () => observer.disconnect()
  }, [items, map, picking, selected])
  return null
}
