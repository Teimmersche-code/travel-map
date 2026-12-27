import { Marker, type GeoJSONSource, type Map } from 'maplibre-gl'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { frameMap } from '../map/TripMarkers'
import { routeColors } from '../map/style-config'
import type { Coordinates } from '../places/google-maps'
import { blankTap, closestSketchEdge, sketchLines, type SketchEdit, type SketchPoint } from './route-sketch'

const sourceId = 'route-sketch'
const tailId = 'route-sketch-tail'
const pointHitRadius = 18
const holdDelay = 500
type Pixel = { x: number; y: number }
type Target =
  | { type: 'turn'; index: number }
  | { type: 'edge'; index: number; point: Coordinates }
  | { type: 'blank'; index: number; action: 'deselect' | 'append' }
type Preview =
  | { type: 'hover'; point: Coordinates }
  | { type: 'insert' | 'move'; index: number; point: Coordinates }
type Press = { id: number; origin: Pixel; target: Target; claimed: boolean; moved: boolean }

function marker(point: Coordinates, element: HTMLElement) {
  return new Marker({ element }).setLngLat([point.lng, point.lat])
}

export function RouteSketchMap({ map, from, to, turns, complete, walking, editable, selected, select, edit }: {
  map?: Map; from: Coordinates; to: Coordinates; turns: SketchPoint[]; complete: boolean; walking: boolean;
  editable: boolean; selected?: number; select: (index?: number) => void; edit: (action: SketchEdit) => void;
}) {
  const [preview, setPreview] = useState<Preview>()
  const turnMarkers = useRef<Marker[]>([])
  const path = [from, ...turns, to]
  const drag = preview?.type === 'hover' ? undefined : preview
  const lineData = useMemo<GeoJSON.FeatureCollection<GeoJSON.LineString>>(() => {
    const dataPath = [from, ...turns, to]
    if (drag?.type === 'move') dataPath[drag.index + 1] = drag.point
    if (drag?.type === 'insert') dataPath.splice(drag.index + 1, 0, drag.point)
    const { solid, tail } = sketchLines(dataPath, complete)
    return {
      type: 'FeatureCollection',
      features: [solid, tail].flatMap((points, index) => points.length < 2 ? [] : [{
        type: 'Feature', properties: { tail: index === 1 },
        geometry: { type: 'LineString', coordinates: points.map(({ lng, lat }) => [lng, lat]) },
      }]),
    }
  }, [from, to, turns, complete, drag])
  const frame = useEffectEvent((target: Map) => frameMap(target, path))
  const showLine = useEffectEvent(() => {
    if (!map || map.getSource(sourceId) || !map.isStyleLoaded()) return
    const color = routeColors[walking ? 'walk' : 'manual']
    map.addSource(sourceId, { type: 'geojson', data: lineData })
    map.addLayer({
      id: sourceId, source: sourceId, type: 'line', filter: ['==', ['get', 'tail'], false],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': color, 'line-width': 5 },
    })
    map.addLayer({
      id: tailId, source: sourceId, type: 'line', filter: ['==', ['get', 'tail'], true],
      layout: { 'line-cap': 'round' },
      paint: { 'line-color': color, 'line-width': 4, 'line-opacity': 0.48, 'line-dasharray': [1.4, 2] },
    })
  })

  useEffect(() => {
    if (!map) return
    const onLoad = () => showLine()
    const doubleClickZoom = map.doubleClickZoom.isEnabled()
    map.doubleClickZoom.disable()
    frame(map)
    onLoad()
    map.on('style.load', onLoad)
    map.on('idle', onLoad)
    return () => {
      map.off('style.load', onLoad)
      map.off('idle', onLoad)
      if (!map.getContainer().isConnected) return
      if (doubleClickZoom) map.doubleClickZoom.enable()
      if (map.getStyle()) {
        if (map.getLayer(tailId)) map.removeLayer(tailId)
        if (map.getLayer(sourceId)) map.removeLayer(sourceId)
        if (map.getSource(sourceId)) map.removeSource(sourceId)
      }
    }
  }, [map])

  const choose = useEffectEvent((index?: number) => select(index))
  useEffect(() => {
    if (!map) return
    const endpoints = [{ point: from, label: '起點' }, { point: to, label: '終點' }].map(({ point, label }) => {
      const element = document.createElement('span')
      element.className = 'sketch-marker sketch-endpoint'
      element.textContent = label
      return marker(point, element).addTo(map)
    })
    turnMarkers.current = turns.map((point, index) => {
      const element = document.createElement('button')
      element.type = 'button'
      element.disabled = !editable
      element.className = 'sketch-marker sketch-turn'
      element.dataset.sketchTurn = String(index)
      element.setAttribute('aria-label', point.station ?? `轉折點 ${index + 1}`)
      element.addEventListener('click', event => {
        if (event.detail === 0) choose(index)
      })
      if (point.station) {
        const label = document.createElement('span')
        label.className = 'sketch-station-name'
        label.textContent = point.station
        element.append(label)
      }
      return marker(point, element).addTo(map)
    })
    return () => {
      for (const item of [...endpoints, ...turnMarkers.current]) item.remove()
      turnMarkers.current = []
    }
  }, [map, from, to, turns, editable])

  useEffect(() => {
    map?.getSource<GeoJSONSource>(sourceId)?.setData(lineData)
  }, [map, lineData])
  useEffect(() => {
    turnMarkers.current.forEach((item, index) => {
      const point = drag?.type === 'move' && drag.index === index ? drag.point : turns[index]
      item.setLngLat([point.lng, point.lat])
      item.getElement().setAttribute('aria-pressed', String(index === selected))
    })
  }, [map, from, to, editable, turns, drag, selected])
  const floatingMarker = useRef<Marker>(null)
  useEffect(() => {
    if (!map) return
    const element = document.createElement('span')
    element.className = 'sketch-marker sketch-floating'
    element.setAttribute('aria-hidden', 'true')
    const item = floatingMarker.current = new Marker({ element })
    return () => { item.remove(); floatingMarker.current = null }
  }, [map])
  useEffect(() => {
    const item = floatingMarker.current
    if (!map || !item) return
    if (preview?.type === 'hover' || preview?.type === 'insert') {
      item.setLngLat([preview.point.lng, preview.point.lat]).addTo(map)
    }
    return () => { item.remove() }
  }, [map, preview])

  const apply = useEffectEvent((action: SketchEdit) => edit(action))
  const hit = useEffectEvent((map: Map, pixel: Pixel, touch: boolean, target: Element | null): Target | undefined => {
    if (target?.closest('.sketch-endpoint')) return
    const turn = target?.closest<HTMLElement>('[data-sketch-turn]')?.dataset.sketchTurn
    if (turn !== undefined) return { type: 'turn', index: Number(turn) }
    const anchor = map.unproject([pixel.x, pixel.y]).lng
    const points = path.map(({ lng, lat }) => map.project([lng + 360 * Math.round((anchor - lng) / 360), lat]))
    const paths = sketchLines(points, complete)
    const edge = closestSketchEdge(paths.solid, pixel, touch ? 21 : pointHitRadius)
    if (edge) return { type: 'edge', index: edge.index, point: unproject(map, edge.point) }
    const action = blankTap(selected, complete)
    if (action && !closestSketchEdge(paths.tail, pixel, 5)) return { type: 'blank', index: turns.length, action }
  })
  useEffect(() => {
    if (!map || !editable) return
    return bindGestures(map, !complete, {
      hit: (pixel, touch, target) => hit(map, pixel, touch, target),
      preview: setPreview, edit: action => apply(action), select: index => choose(index),
    })
  }, [map, editable, complete])
  return null
}

function unproject(map: Map, pixel: Pixel): Coordinates {
  const { lng, lat } = map.unproject([pixel.x, pixel.y]).wrap()
  return { lng, lat }
}

function bindGestures(map: Map, drawing: boolean, actions: {
  hit: (pixel: Pixel, touch: boolean, target: Element | null) => Target | undefined;
  preview: (preview?: Preview) => void; edit: (action: SketchEdit) => void; select: (index?: number) => void;
}) {
  const surface = map.getCanvasContainer()
  const cursor = (value = '') => { surface.dataset.sketchCursor = value || (drawing ? 'crosshair' : '') }
  let press: Press | undefined
  let hold: number | undefined
  let resumePan = false
  const pixel = (event: PointerEvent) => {
    const bounds = surface.getBoundingClientRect()
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
  }
  const stopHold = () => { window.clearTimeout(hold); hold = undefined }
  function reset() {
    stopHold()
    const id = press?.id
    press = undefined
    if (id !== undefined && surface.hasPointerCapture(id)) surface.releasePointerCapture(id)
    if (resumePan) map.dragPan.enable()
    resumePan = false
    cursor()
    actions.preview()
  }
  function claim(current: Press) {
    current.claimed = true
    resumePan = map.dragPan.isEnabled()
    map.dragPan.disable()
    surface.setPointerCapture(current.id)
    if (current.target.type === 'edge') {
      cursor('grabbing')
      actions.preview({ type: 'hover', point: current.target.point })
    }
  }
  function targetAt(event: PointerEvent, point: Pixel) {
    return actions.hit(point, event.pointerType === 'touch', event.target instanceof Element ? event.target : null)
  }
  function down(event: PointerEvent) {
    if (press) {
      if (press.id !== event.pointerId) reset()
      return
    }
    if (!event.isPrimary || event.button !== 0) return
    const origin = pixel(event)
    const target = targetAt(event, origin)
    if (!target) return
    const current = press = { id: event.pointerId, origin, target, claimed: false, moved: false }
    if (target.type === 'blank') return
    if (event.pointerType === 'touch' && target.type === 'edge') {
      hold = window.setTimeout(() => claim(current), holdDelay)
    } else {
      event.preventDefault()
      claim(current)
    }
  }
  function move(event: PointerEvent) {
    const point = pixel(event)
    if (!press) {
      if (event.pointerType === 'touch' || event.buttons !== 0) return
      const target = targetAt(event, point)
      cursor(target?.type === 'edge' || target?.type === 'turn' ? 'pointer' : '')
      actions.preview(target?.type === 'edge' ? { type: 'hover', point: target.point } : undefined)
      return
    }
    if (press.id !== event.pointerId) return
    const { origin, target } = press
    const slop = !press.claimed && target.type === 'edge' && event.pointerType === 'touch' ? 8 : 3
    press.moved ||= Math.hypot(point.x - origin.x, point.y - origin.y) >= slop
    if (!press.moved) return
    stopHold()
    if (press.claimed && target.type !== 'blank') {
      cursor('grabbing')
      actions.preview({ type: target.type === 'turn' ? 'move' : 'insert', index: target.index, point: unproject(map, point) })
    }
  }
  function up(event: PointerEvent) {
    if (!press || event.pointerId !== press.id) return
    const { target, moved, claimed } = press
    const point = pixel(event)
    const releasedOnMap = surface.contains(event.target as Node)
    reset()
    if (target.type === 'turn' && claimed) {
      if (moved) actions.edit({ type: 'move', index: target.index, point: unproject(map, point) })
      else actions.select(target.index)
    }
    if (target.type === 'edge' && claimed) {
      actions.edit({ type: 'insert', index: target.index, point: moved ? unproject(map, point) : target.point })
    }
    if (target.type === 'blank' && !moved && releasedOnMap) {
      if (target.action === 'deselect') actions.select()
      else actions.edit({ type: 'insert', index: target.index, point: unproject(map, point) })
    }
    if (event.pointerType !== 'touch' && releasedOnMap && claimed) cursor('pointer')
  }
  const cancel = (event: PointerEvent) => { if (press?.id === event.pointerId) reset() }
  const lostCapture = (event: PointerEvent) => { if (event.target === surface) cancel(event) }
  const clearHover = () => { if (!press) { actions.preview(); cursor() } }
  const dragStarted = () => { if (press && !press.claimed) { press.moved = true; stopHold() } }
  const noMenu = (event: Event) => event.preventDefault()
  cursor()
  surface.addEventListener('pointerdown', down, true)
  surface.addEventListener('pointermove', move)
  surface.addEventListener('pointerleave', clearHover)
  surface.addEventListener('lostpointercapture', lostCapture)
  surface.addEventListener('contextmenu', noMenu)
  window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', cancel, true)
  window.addEventListener('blur', reset)
  map.on('dragstart', dragStarted)
  map.on('movestart', clearHover)
  return () => {
    surface.removeEventListener('pointerdown', down, true)
    surface.removeEventListener('pointermove', move)
    surface.removeEventListener('pointerleave', clearHover)
    surface.removeEventListener('lostpointercapture', lostCapture)
    surface.removeEventListener('contextmenu', noMenu)
    window.removeEventListener('pointerup', up, true)
    window.removeEventListener('pointercancel', cancel, true)
    window.removeEventListener('blur', reset)
    map.off('dragstart', dragStarted)
    map.off('movestart', clearHover)
    reset()
    delete surface.dataset.sketchCursor
  }
}
