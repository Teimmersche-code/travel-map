import { Marker, type Map, type MapMouseEvent } from 'maplibre-gl'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatDistance } from '../legs/route-view'
import { offlineHint, useNetworkMessage } from '../trips/online'
import { distanceMeters, fullMapsUrl, shortMapsUrl, type Coordinates } from './google-maps'
import { coordinates, googleLink, locateGoogle, photonPlaces, reversePlace, safariHint, searchMessage,
  searchPlaces, type LocationResult, type MapView } from './search'
import { ActionButton, Icon, TopBar, WarningLine } from '../ui/controls'

export type PickerStage = 'search' | 'confirm' | 'adjust'

function viewport(map?: Map): MapView | undefined {
  if (!map) return
  const center = map.getCenter().wrap()
  const bounds = map.getBounds().adjustAntiMeridian()
  return { lat: center.lat, lng: center.lng, zoom: map.getZoom(),
    bounds: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()] }
}

function Attribution({ photon = false }: { photon?: boolean }) {
  return <small className="search-attribution">
    <a href={photon ? 'https://photon.komoot.io/' : 'https://nominatim.org/'} target="_blank" rel="noreferrer">{photon ? 'Photon（komoot）' : 'Nominatim'}</a> · {' '}
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
  </small>
}

export function LocationPicker({ map, online, relocate, confirm, cancel, stageChanged }: {
  map?: Map, online: boolean, relocate?: Coordinates, confirm: (location: LocationResult) => void, cancel: () => void,
  stageChanged: (stage: PickerStage) => void,
}) {
  const [input, setInput] = useState('')
  const [address, setAddress] = useState('')
  const [addressMode, setAddressMode] = useState(false)
  const [pin, setPin] = useState<LocationResult | undefined>(() => relocate &&
    { lat: relocate.lat, lng: relocate.lng, name: '', address: '', source: '座標' })
  const [directAdjustment, setDirectAdjustment] = useState(!!relocate)
  const [adjusting, setAdjusting] = useState(!!relocate)
  const [adjustmentDistance, setAdjustmentDistance] = useState(() => formatDistance(0))
  const [suggestions, setSuggestions] = useState<LocationResult[]>([])
  const [results, setResults] = useState<LocationResult[]>()
  const [restored, setRestored] = useState(false)
  const [searched, setSearched] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useNetworkMessage()
  const active = useRef<AbortController>(null)
  const suggestionRequest = useRef<AbortController>(null)
  const searchPanel = useRef<HTMLElement>(null)
  const searchSnapshot = useRef<{ scrollTop: number; camera?: { center: ReturnType<Map['getCenter']>; zoom: number } }>(null)
  const mapRef = useRef(map)
  useEffect(() => { mapRef.current = map }, [map])
  const text = input.trim()
  const mapsUrl = !!(shortMapsUrl(text) || fullMapsUrl(text))
  const urlLike = /^(https?:\/\/|www\.)/i.test(text)
  const stage = adjusting ? 'adjust' : pin ? 'confirm' : 'search'
  useLayoutEffect(() => { stageChanged(stage) }, [stage, stageChanged])
  useLayoutEffect(() => {
    if (stage !== 'search' || !restored || !searchSnapshot.current) return
    const snapshot = searchSnapshot.current
    const frame = requestAnimationFrame(() => {
      // The workspace has switched back to the full-height search panel.
      const scroll = searchPanel.current?.closest('.trip-panel-scroll')
      if (scroll) scroll.scrollTop = snapshot.scrollTop
      if (map && snapshot.camera) map.stop().resize().jumpTo(snapshot.camera)
      searchSnapshot.current = null
    })
    return () => cancelAnimationFrame(frame)
  }, [stage, restored, map])

  useEffect(() => () => active.current?.abort(), [])
  useEffect(() => {
    if (!online) {
      active.current?.abort()
      setBusy(false)
    }
  }, [online])
  useEffect(() => {
    if (!map || !pin) return
    map.stop().jumpTo({ center: [pin.lng, Math.max(-85, Math.min(85, pin.lat))], zoom: 17 })
    if (!adjusting) {
      const marker = new Marker({ color: '#a8283f' }).setLngLat([pin.lng, pin.lat]).addTo(map)
      return () => { marker.remove() }
    }

    const origin = map.getCenter()
    const element = map.getCanvasContainer().ownerDocument.createElement('div')
    element.className = 'adjustment-origin'
    element.setAttribute('aria-hidden', 'true')
    const marker = new Marker({ element, draggable: false }).setLngLat(origin).addTo(map)
    const updateDistance = () => setAdjustmentDistance(formatDistance(distanceMeters(origin, map.getCenter())))
    updateDistance()
    map.on('move', updateDistance)
    return () => {
      map.off('move', updateDistance)
      marker.remove()
    }
  }, [map, pin, adjusting])
  useEffect(() => {
    if (!map || !adjusting) return
    // The workspace map uses MapLibre's default zoom anchors outside adjustment.
    const { dragPan, scrollZoom, touchZoomRotate, doubleClickZoom } = map
    const scrollEnabled = scrollZoom.isEnabled()
    const touchEnabled = touchZoomRotate.isEnabled()
    const doubleClickEnabled = doubleClickZoom.isEnabled()
    const zoomAtCrosshair = (event: MapMouseEvent) => {
      map.easeTo({ zoom: map.getZoom() + (event.originalEvent.shiftKey ? -1 : 1) })
    }
    if (scrollEnabled) {
      scrollZoom.disable()
      scrollZoom.enable({ around: 'center' })
    }
    if (touchEnabled) {
      touchZoomRotate.disable()
      touchZoomRotate.enable({ around: 'center' })
    }
    if (doubleClickEnabled) {
      doubleClickZoom.disable()
      map.on('dblclick', zoomAtCrosshair)
    }

    const canvas = map.getCanvasContainer()
    const touches = new AbortController()
    let panSuspended = false
    const updateDragPan = (event: TouchEvent) => {
      const mapTouchCount = Array.from(event.touches).filter(touch => canvas.contains(touch.target as Node)).length
      const multipleTouches = mapTouchCount >= 2
      if (multipleTouches === panSuspended) return
      panSuspended = multipleTouches
      if (panSuspended) {
        // Clear any queued pan or inertia before MapLibre starts the pinch.
        map.stop()
        dragPan.disable()
      } else {
        dragPan.enable()
      }
    }
    if (dragPan.isEnabled()) {
      for (const event of ['touchstart', 'touchend', 'touchcancel'] as const) {
        canvas.addEventListener(event, updateDragPan, { capture: true, passive: true, signal: touches.signal })
      }
    }
    return () => {
      touches.abort()
      if (panSuspended) dragPan.enable()
      if (scrollEnabled) {
        scrollZoom.disable()
        scrollZoom.enable()
      }
      if (touchEnabled) {
        touchZoomRotate.disable()
        touchZoomRotate.enable()
      }
      if (doubleClickEnabled) {
        map.off('dblclick', zoomAtCrosshair)
        doubleClickZoom.enable()
      }
    }
  }, [map, adjusting])
  useEffect(() => {
    if (!online || addressMode || pin || results || busy || restored || urlLike || [...text].length < 3) return
    const controller = new AbortController()
    suggestionRequest.current = controller
    const timer = window.setTimeout(() => {
      void photonPlaces(text, viewport(mapRef.current), controller.signal)
        .then(items => { if (!controller.signal.aborted) setSuggestions(items) }).catch(() => {})
    }, 300)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [online, addressMode, pin, results, busy, restored, urlLike, text])

  async function run(operation: (signal: AbortSignal) => Promise<void>) {
    if (!online) { setError(offlineHint); return }
    active.current?.abort()
    suggestionRequest.current?.abort()
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setError('')
    try { await operation(controller.signal) }
    catch (error) {
      if (!controller.signal.aborted) setError(searchMessage(error))
    } finally {
      if (active.current === controller) {
        active.current = null
        setBusy(false)
      }
    }
  }
  function choose(value: LocationResult) {
    searchSnapshot.current = {
      scrollTop: searchPanel.current?.closest('.trip-panel-scroll')?.scrollTop ?? 0,
      camera: map && { center: map.getCenter(), zoom: map.getZoom() },
    }
    suggestionRequest.current?.abort()
    setError('')
    setPin(value)
  }
  function search() {
    const query = addressMode ? address.trim() : text
    if (!query) return
    if (!online) { setError(offlineHint); return }
    if (!addressMode && urlLike && !mapsUrl) { setError('請貼上 Google Maps 網址，或輸入地點名稱或地址。'); return }
    setSuggestions([])
    void run(async signal => {
      const view = viewport(map)
      if (!addressMode && mapsUrl) {
        const location = await locateGoogle(query, view, signal)
        signal.throwIfAborted()
        if (location) choose(location)
        else { setResults([]); setSearched(query) }
        return
      }
      const rows = await searchPlaces(query, view, signal, addressMode ? '地址定位' : '名稱搜尋')
      signal.throwIfAborted()
      setResults(rows)
      setSearched(query)
      if (addressMode && rows[0]) choose({ ...rows[0], name: '', chinese: undefined })
    })
  }
  function finishAdjusting() {
    if (!map || !pin) return
    const center = map.getCenter().wrap()
    const point = { ...pin, lat: center.lat, lng: center.lng, address: '', adjusted: true }
    if (directAdjustment) {
      if (online) confirm(point)
      return
    }
    setAdjusting(false)
    setError('')
    setPin(point)
    if (!online) return
    void run(async signal => {
      const address = await reversePlace(point, signal)
      signal.throwIfAborted()
      setPin(current => current === point ? { ...point, address } : current)
    })
  }
  function reselect() {
    active.current?.abort()
    setBusy(false)
    setPin(undefined)
    setRestored(!!searchSnapshot.current)
    setError('')
  }

  if (adjusting) {
    const instruction = '拖動地圖，將正確位置移到準星下方。'
    const workspace = map?.getContainer().closest('.trip-workspace')
    return <section className="place-search">
    {workspace && createPortal(<p className="adjust-map-help">{instruction}</p>, workspace)}
    <p className="adjust-sidebar-help">{instruction}</p>
    {map && <p>距原位置 {adjustmentDistance}</p>}
    <div className="map-crosshair" aria-hidden="true" />
    <div className="buttons"><ActionButton onClick={() => directAdjustment ? cancel() : setAdjusting(false)}>取消</ActionButton>
      <ActionButton variant="primary" disabled={!map || (directAdjustment && !online)} onClick={finishAdjusting}>完成</ActionButton></div>
    {directAdjustment && <button type="button" className="relocate-search" onClick={() => {
      setDirectAdjustment(false)
      setAdjusting(false)
      reselect()
    }}>改用搜尋或網址</button>}
    {directAdjustment && !online && <small>需要網路</small>}
    </section>
  }
  if (pin) {
    const warn = pin.precision === '街道' || pin.precision === '區域' || pin.precision === '地圖中心' ||
      pin.source === 'Google Maps 網址（地址定位）'
    return <section className="place-search">
      <TopBar leading={<ActionButton variant="icon" aria-label="返回搜尋" onClick={reselect}><Icon name="back" /></ActionButton>}
        title={<h2>確認位置</h2>} />
      {pin.name && <strong>{[pin.chinese, pin.name].filter(Boolean).join(' ')}</strong>}
      <p>{pin.address || `${pin.lat.toFixed(6)}, ${pin.lng.toFixed(6)}`}</p>
      <p className="ui-fine-print">{pin.source}{pin.adjusted && '（已微調）'}{pin.precision && !pin.adjusted && ' · ' + pin.precision}
        {' · '}<a href={googleLink(pin)} target="_blank" rel="noreferrer">在 Google Maps 比對</a></p>
      {warn && !pin.adjusted && <WarningLine>位置可能有偏差，可用「在 Google Maps 比對」比對後微調。</WarningLine>}
      <div className="buttons"><ActionButton className={!online ? 'needs-network' : ''} aria-disabled={!online} disabled={!map || busy} onClick={() => {
        if (online) setAdjusting(true); else setError(offlineHint)
      }}>微調位置{!online && <small>需要網路</small>}</ActionButton>
        <ActionButton variant="primary" className={!online ? 'needs-network' : ''} aria-disabled={!online} onClick={() => {
        if (online) confirm(pin); else setError(offlineHint)
      }}>確認位置{!online && <small>需要網路</small>}</ActionButton></div>
      {error && <p role="alert">{error}</p>}
    </section>
  }
  const rows = results ?? suggestions
  return <section className="place-search" ref={searchPanel}>
    <form className="location-search-bar" onSubmit={event => { event.preventDefault(); search() }}>
      <ActionButton onClick={() => {
        if (addressMode) { setAddressMode(false); setResults(undefined); setRestored(false); setError('') }
        else cancel()
      }}>取消</ActionButton>
      <input key={String(addressMode)} autoFocus={!restored || rows.length === 0} maxLength={2048} type="search" value={addressMode ? address : input} autoComplete="off"
        placeholder={addressMode ? '完整地址' : '名稱、地址或網址'} enterKeyHint="search"
        aria-label={addressMode ? '完整地址' : '名稱、地址或 Google Maps 網址'}
          onChange={event => {
            active.current?.abort()
            suggestionRequest.current?.abort()
            setBusy(false)
            setResults(undefined)
            setSuggestions([])
            setRestored(false)
            setError('')
            if (addressMode) setAddress(event.target.value); else setInput(event.target.value)
          }} />
      <ActionButton variant="icon" type="submit" aria-label={addressMode ? '定位地址' : '搜尋'}
        disabled={!online || busy || !(addressMode ? address.trim() : text)}><Icon name="search" /></ActionButton>
    </form>
    {!online ? <p className="ui-fine-print">搜尋需要網路</p> : !text && !addressMode && <ul className="location-examples ui-fine-print">
      <li>輸入地點名稱，例如展館或車站。</li><li>貼上 Google Maps 網址，含分享短網址。</li><li>輸入街道地址，可加上城市名稱。</li></ul>}
    {busy && <p role="status">{mapsUrl && !addressMode ? '正在讀取 Google Maps 網址…' : '查詢中…'}</p>}
    {error && <p role="alert">{error}</p>}
    {!busy && results?.length === 0 && <div>
      <p>找不到「{searched}」。可加上城市名稱，或改用德文／原文名稱。</p>
      {!addressMode && <button className={!online ? 'needs-network' : ''} onClick={() => {
        if (online) { setAddressMode(true); setResults(undefined); setSuggestions([]); setRestored(false) }
        else setError(offlineHint)
      }}>用地址建立</button>}
      <details><summary>怎麼取得 Google Maps 網址</summary><p>{safariHint}</p></details>
    </div>}
    {!busy && rows.length > 0 && <>
      <ul className="search-results">{rows.map(hit => <li key={hit.osm ?? `${hit.lat},${hit.lng}`}>
        <button onClick={() => { if (online) choose(addressMode ? { ...hit, name: '', chinese: undefined } : hit); else setError(offlineHint) }}>
          <strong>{hit.name}</strong>{hit.chinese && <span>{hit.chinese}</span>}
          {results && <small>{[hit.type, hit.address].filter(Boolean).join(' · ')}</small>}
        </button>
      </li>)}
        {!results && <li><button onClick={search}>沒看到？看完整搜尋結果</button></li>}
      </ul>
    </>}
    <details className="coordinates-entry"><summary>其他方式：輸入座標</summary>
      <form onSubmit={event => {
        event.preventDefault()
        if (!online) { setError(offlineHint); return }
        const fields = new FormData(event.currentTarget)
        const point = coordinates(Number(fields.get('latitude')), Number(fields.get('longitude')))
        if (point) choose({ ...point, name: '', address: '', source: '座標' })
        else setError('請輸入有效的緯度與經度。')
      }}>
        <div className="place-field-grid">
          <label>緯度<input name="latitude" type="number" inputMode="decimal" step="any" min="-90" max="90" required /></label>
          <label>經度<input name="longitude" type="number" inputMode="decimal" step="any" min="-180" max="180" required /></label>
        </div>
        <button className={!online ? 'needs-network' : ''}>使用座標{!online && <small>需要網路</small>}</button>
      </form>
    </details>
    {(results !== undefined || suggestions.length > 0) && <footer className="location-attribution"><Attribution photon={!results} /></footer>}
  </section>
}
