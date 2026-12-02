import { Marker, type GeoJSONSource, type Map, type MapMouseEvent } from 'maplibre-gl'
import { useEffect, useEffectEvent, useState } from 'react'
import type { LegOption } from '../model'
import type { PlaceEntry } from '../places/data'
import { frameMap } from '../map/TripMarkers'
import { routeColors } from '../map/style-config'
import { buildSketch, MAX_SKETCH_STATIONS, sketchInterior, type SketchPoint } from './route-sketch'
import { formatDistance, modeLabels } from './route-view'
import { routeDistance } from './polyline'

type ManualMode = NonNullable<LegOption['manualMode']>
const manualModes = ['walk', 'transit', 'taxi', 'other'] as const
const sourceId = 'route-sketch'
const pointHitRadius = 18

function closestEdge(map: Map, path: readonly SketchPoint[], event: MapMouseEvent) {
  const points = path.map(({ lng, lat }) => map.project([
    lng + 360 * Math.round((event.lngLat.lng - lng) / 360), lat,
  ]))
  let closest = -1
  let best = pointHitRadius
  for (let i = 1; i < points.length; i++) {
    const start = points[i - 1]
    const end = points[i]
    const dx = end.x - start.x
    const dy = end.y - start.y
    const length = dx * dx + dy * dy
    const ratio = length ? Math.max(0, Math.min(1, ((event.point.x - start.x) * dx + (event.point.y - start.y) * dy) / length)) : 0
    const distance = Math.hypot(event.point.x - start.x - ratio * dx, event.point.y - start.y - ratio * dy)
    if (distance < best) {
      closest = i - 1
      best = distance
    }
  }
  return closest
}

export function RouteSketch({ map, from, to, option, cancel, save }: {
  map?: Map; from: PlaceEntry; to: PlaceEntry; option?: LegOption; cancel: () => void;
  save: (fields: ReturnType<typeof buildSketch>, manual?: { durationMin: number; manualMode: ManualMode }) => void;
}) {
  const [history, setHistory] = useState<SketchPoint[][]>(() => [option ? sketchInterior(option.segments) : []])
  const [selected, setSelected] = useState<number>()
  const [form, setForm] = useState<'station' | 'details'>()
  const [error, setError] = useState('')
  const turns = history[history.length - 1]
  const path = [from, ...turns, to]
  const atStationLimit = turns.filter(point => point.station).length >= MAX_SKETCH_STATIONS
  const lastTurn = turns.at(-1)
  const editable = !form

  function change(next: SketchPoint[]) {
    setHistory(current => [...current, next])
    setSelected(undefined)
    setError('')
  }

  const clickMap = useEffectEvent((event: MapMouseEvent) => {
    if (!editable) return
    const point = event.lngLat.wrap()
    const next = { lat: point.lat, lng: point.lng }
    if (!option) {
      change([...turns, next])
    } else if (selected !== undefined) {
      change(turns.map((turn, index) => index === selected ? { ...turn, ...next } : turn))
    } else {
      const edge = closestEdge(event.target, path, event)
      if (edge >= 0) change([...turns.slice(0, edge), next, ...turns.slice(edge)])
    }
  })

  const lineData = (): GeoJSON.Feature<GeoJSON.LineString> => ({
    type: 'Feature', properties: {}, geometry: {
      type: 'LineString', coordinates: path.map(({ lng, lat }) => [lng, lat]),
    },
  })
  const showLine = useEffectEvent(() => {
    if (!map || map.getSource(sourceId) || !map.isStyleLoaded()) return
    map.addSource(sourceId, { type: 'geojson', data: lineData() })
    map.addLayer({
      id: sourceId, source: sourceId, type: 'line',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': routeColors[option?.kind === 'walk' ? 'walk' : 'manual'], 'line-width': 5 },
    })
  })
  const frame = useEffectEvent((target: Map) => frameMap(target, path))
  useEffect(() => {
    if (!map) return
    const onLoad = () => showLine()
    const onClick = (event: MapMouseEvent) => clickMap(event)
    const doubleClickZoom = map.doubleClickZoom.isEnabled()
    map.doubleClickZoom.disable()
    frame(map)
    onLoad()
    map.on('style.load', onLoad)
    map.on('idle', onLoad)
    map.on('click', onClick)
    return () => {
      map.off('style.load', onLoad)
      map.off('idle', onLoad)
      map.off('click', onClick)
      if (doubleClickZoom) map.doubleClickZoom.enable()
      if (map.getLayer(sourceId)) map.removeLayer(sourceId)
      if (map.getSource(sourceId)) map.removeSource(sourceId)
    }
  }, [map])
  useEffect(() => {
    if (!map) return
    map.getSource<GeoJSONSource>(sourceId)?.setData(lineData())
    const markers = path.map((point, index) => {
      const endpoint = index === 0 || index === path.length - 1
      const label = index === 0 ? '起點' : index === path.length - 1 ? '終點' : turns[index - 1].station
      const button = option && editable && !endpoint ? document.createElement('button') : undefined
      const element = button ?? document.createElement('span')
      element.className = 'sketch-marker'
      element.classList.toggle('sketch-station', !!label)
      element.textContent = label ?? ''
      if (button) {
        button.type = 'button'
        button.title = label ?? `轉折點 ${index}`
        button.setAttribute('aria-pressed', String(selected === index - 1))
        button.addEventListener('click', event => {
          event.stopPropagation()
          setSelected(current => current === index - 1 ? undefined : index - 1)
        })
      }
      return new Marker({ element }).setLngLat([point.lng, point.lat]).addTo(map)
    })
    return () => markers.forEach(marker => marker.remove())
  }, [map, from, to, turns, selected, editable, option])

  function finish(manual?: { durationMin: number; manualMode: ManualMode }) {
    try {
      const result = buildSketch(from, to, turns, option?.kind === 'walk' || (manual?.manualMode ?? option?.manualMode) === 'walk')
      if (option?.kind === 'walk' && result.segments.length === 1) {
        result.segments[0].durationMin = option.segments.length === 1 ? option.segments[0].durationMin : option.durationMin
      }
      save(result, manual)
    } catch (error) {
      setError(error instanceof Error ? error.message : '無法儲存路線。')
    }
  }

  return <section className="place-detail route-sketch" aria-label={option ? '修改路線' : '手動描線'}>
    <header><h2>{option ? '修改路線' : '手動描線'}</h2><button onClick={cancel}>取消</button></header>
    <p>{from.name} → {to.name}</p>
    {form === 'station' ? <form onSubmit={event => {
      event.preventDefault()
      if (!lastTurn) return
      const name = String(new FormData(event.currentTarget).get('station')).trim()
      if (!name) { setError('請輸入站名。'); return }
      change([...turns.slice(0, -1), { ...lastTurn, station: name }])
      setForm(undefined)
    }}>
      <label>站名<input name="station" maxLength={200} required /></label>
      <div className="buttons"><button type="button" onClick={() => { setForm(undefined); setError('') }}>返回描線</button>
        <button className="primary">儲存站點</button></div>
    </form> : form === 'details' ? <form onSubmit={event => {
      event.preventDefault()
      const fields = new FormData(event.currentTarget)
      const mode = manualModes.find(mode => mode === fields.get('mode'))
      const durationMin = (event.currentTarget.elements.namedItem('durationMin') as HTMLInputElement).valueAsNumber
      if (mode && Number.isFinite(durationMin) && durationMin >= 0) finish({ durationMin, manualMode: mode })
    }}>
      <label>交通方式<select name="mode" defaultValue="" required><option value="" disabled>選擇方式</option>
        {manualModes.map(mode => <option key={mode} value={mode}>{modeLabels[mode]}</option>)}
      </select></label>
      <label>時間（分鐘）<input name="durationMin" type="number" min="0" step="any" inputMode="decimal" required /></label>
      <div className="buttons"><button type="button" onClick={() => { setForm(undefined); setError('') }}>返回描線</button>
        <button className="primary">儲存方案</button></div>
    </form> : <>
      <p>{option ? selected === undefined ? '點轉折點可選取，點線段可新增轉折點。' : '點地圖上的新位置以移動選取的轉折點。' :
        '依序點地圖加入轉折點。起點與終點已固定。'}</p>
      <div className="buttons">
        <button disabled={history.length === 1} onClick={() => {
          setHistory(current => current.slice(0, -1))
          setSelected(undefined)
          setError('')
        }}>復原</button>
        {option ? <button disabled={selected === undefined} onClick={() => change(turns.filter((_, index) => index !== selected))}>
          刪除轉折點</button> :
          <button disabled={!lastTurn || !!lastTurn.station || atStationLimit} onClick={() => setForm('station')}>標記站點</button>}
        <button className="primary" disabled={!map || (option !== undefined && history.length === 1)} onClick={() => {
          if (option) finish()
          else setForm('details')
        }}>完成</button>
      </div>
      {!option && atStationLimit && <p>最多可標記 15 個中途站點（16 段）。</p>}
    </>}
    <p className="route-meta">路線距離 {formatDistance(routeDistance(path))}</p>
    {error && <p role="alert">{error}</p>}
  </section>
}
