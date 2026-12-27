import { Marker, type Map, type MapMouseEvent } from 'maplibre-gl'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatDistance } from '../legs/route-view'
import { offlineHint, useNetworkMessage } from '../trips/online'
import { distanceMeters, fullMapsUrl, shortMapsUrl, type Coordinates } from './google-maps'
import { coordinates, googleLink, locateGoogle, photonPlaces, reversePlace, safariHint, searchMessage,
  searchPlaces, searchViewbox, type LocationResult, type MapView } from './search'
import { SearchPins } from './SearchPins'
import { confirmName } from './confirm-name'
import { countryName } from '../trips/countries'
import { ActionButton, GroupCard, Icon, TopBar, WarningLine } from '../ui/controls'

export type PickerStage = 'search' | 'confirm' | 'adjust'

function viewport(map?: Map): MapView | undefined {
  if (!map) return
  const center = map.getCenter().wrap()
  const bounds = map.getBounds().adjustAntiMeridian()
  return { lat: center.lat, lng: center.lng, zoom: map.getZoom(),
    bounds: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()] }
}

function Attribution({ photon = false, nominatim = !photon }: { photon?: boolean; nominatim?: boolean }) {
  return <small className="search-attribution">
    {photon && <><a href="https://photon.komoot.io/" target="_blank" rel="noreferrer">Photon（komoot）</a> · </>}
    {nominatim && <><a href="https://nominatim.org/" target="_blank" rel="noreferrer">Nominatim</a> · </>}
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
  </small>
}

function ResultLabel({ place }: { place: LocationResult }) {
  const where = [place.city, place.country && countryName(place.country)].filter(Boolean).join('，')
  return <span className="result-label">
    <span className="result-name">{place.chinese && <strong>{place.chinese}</strong>}
      <span>{place.name || place.source}</span></span>
    <small>{[place.type || '地點', where].filter(Boolean).join(' · ')}</small>
  </span>
}

type UrlFailure = { title: string; name?: string; address?: string }

export function LocationPicker({ map, online, countries, relocate, confirm, cancel, stageChanged }: {
  map?: Map, online: boolean, countries: string[], relocate?: Coordinates, confirm: (location: LocationResult) => void, cancel: () => void,
  stageChanged: (stage: PickerStage) => void,
}) {
  const [input, setInput] = useState('')
  const [address, setAddress] = useState('')
  const [addressMode, setAddressMode] = useState(false)
  const [selected, setSelected] = useState(0)
  const [camera, setCamera] = useState({ showAll: true })
  const [formal, setFormal] = useState(false)
  const [bias, setBias] = useState<MapView>()
  const [worldwide, setWorldwide] = useState(false)
  const [failure, setFailure] = useState<UrlFailure>()
  const [addressName, setAddressName] = useState('')
  const [directPin] = useState<LocationResult | undefined>(() => relocate &&
    { ...relocate, name: '', address: '', source: '座標' })
  const [directAdjustment, setDirectAdjustment] = useState(!!relocate)
  const [adjusting, setAdjusting] = useState(!!relocate)
  const [adjustmentDistance, setAdjustmentDistance] = useState(() => formatDistance(0))
  const [suggestionFailed, setSuggestionFailed] = useState(false)
  const [suggestions, setSuggestions] = useState<LocationResult[]>([])
  const [results, setResults] = useState<LocationResult[]>()
  const pin = directAdjustment ? directPin : results?.[selected]
  const inputField = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const resultScroll = useRef(0)
  const scrollFrame = useRef<number>(undefined)
  const selectResult = useCallback((index: number) => {
    active.current?.abort()
    setBusy(false)
    setSelected(index)
    setCamera({ showAll: false })
    if (scrollFrame.current !== undefined) cancelAnimationFrame(scrollFrame.current)
    scrollFrame.current = requestAnimationFrame(() => list.current?.children[index]?.scrollIntoView({ block: 'nearest' }))
  }, [])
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
    if (stage !== 'confirm') return
    const frame = requestAnimationFrame(() => {
      const scroller = list.current?.parentElement
      if (scroller) scroller.scrollTop = resultScroll.current
    })
    return () => cancelAnimationFrame(frame)
  }, [stage, results])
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

  useLayoutEffect(() => () => {
    if (scrollFrame.current !== undefined) cancelAnimationFrame(scrollFrame.current)
    active.current?.abort()
    active.current = null
    suggestionRequest.current?.abort()
  }, [])
  useEffect(() => {
    if (!online) {
      active.current?.abort()
      setBusy(false)
    }
  }, [online])
  useEffect(() => {
    if (!map || !pin || !adjusting) return
    map.stop().jumpTo({ center: [pin.lng, Math.max(-85, Math.min(85, pin.lat))], zoom: 17 })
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
      if (!map.getContainer().isConnected) return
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
    if (!online || addressMode || failure || pin || results || busy || restored || urlLike || [...text].length < 3) return
    const controller = new AbortController()
    suggestionRequest.current = controller
    const timer = window.setTimeout(() => {
      void photonPlaces(text, viewport(mapRef.current), controller.signal, countries)
        .then(items => {
          if (controller.signal.aborted) return
          setSuggestions(items)
          setSuggestionFailed(false)
        }).catch(() => {
          if (controller.signal.aborted) return
          setSuggestions([])
          setSuggestionFailed(true)
        })
    }, 300)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [online, addressMode, pin, results, busy, restored, urlLike, text, countries, failure])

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
  function rememberInput() {
    searchSnapshot.current = {
      scrollTop: searchPanel.current?.closest('.trip-panel-scroll')?.scrollTop ?? 0,
      camera: map && { center: map.getCenter(), zoom: map.getZoom() },
    }
    inputField.current?.blur()
    suggestionRequest.current?.abort()
  }
  function display(rows: LocationResult[], query: string, isFormal: boolean) {
    resultScroll.current = 0
    setResults(rows)
    setSearched(query)
    setFormal(isFormal)
    setSelected(0)
    setCamera({ showAll: rows.length > 1 })
    setRestored(false)
    setError('')
  }
  function choose(value: LocationResult) {
    rememberInput()
    display([value], addressMode ? address : text || value.source, false)
  }
  function search(all = worldwide, removeBias = false) {
    const query = addressMode ? address.trim() : text
    if (!query) return
    if (!online) { setError(offlineHint); return }
    if (!addressMode && urlLike && !mapsUrl) { setError('請貼上 Google Maps 網址，或輸入地點名稱或地址。'); return }
    const view = removeBias ? undefined : results ? bias : viewport(map)
    if (!results) rememberInput()
    void run(async signal => {
      if (!addressMode && mapsUrl) {
        let details: UrlFailure = { title: '這個網址沒有地點資訊' }
        try {
          const location = await locateGoogle(query, view, signal, undefined, undefined,
            value => { details = { title: '這個網址定位不到', ...value } })
          signal.throwIfAborted()
          if (location) display([location], location.name || location.source, false)
          else setFailure(details)
        } catch (reason) {
          signal.throwIfAborted()
          if (!(reason instanceof Error) || reason.message !== 'shortlink') throw reason
          setFailure({ title: '無法讀取這個短網址' })
        }
        return
      }
      const rows = await searchPlaces(query, view, signal, addressMode ? '地址定位' : '名稱搜尋', all ? [] : countries)
      signal.throwIfAborted()
      setBias(view)
      setWorldwide(all)
      if (addressMode && rows.length) {
        display([rows[0]], query, true)
      } else display(rows, query, true)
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
    setCamera({ showAll: false })
    setResults(current => current?.map((row, i) => i === selected ? point : row))
    if (!online) return
    void run(async signal => {
      const address = await reversePlace(point, signal)
      signal.throwIfAborted()
      setResults(current => current?.map(row => row === point ? { ...point, address } : row))
    })
  }
  function reselect() {
    active.current?.abort()
    setBusy(false)
    setResults(undefined)
    setFailure(undefined)
    setRestored(!!searchSnapshot.current)
    setError('')
  }

  function updateInput(value: string) {
    active.current?.abort()
    suggestionRequest.current?.abort()
    setBusy(false)
    setResults(undefined)
    setFailure(undefined)
    setSuggestions([])
    if ([...value.trim()].length < 3 || /^(https?:\/\/|www\.)/i.test(value.trim())) setSuggestionFailed(false)
    setRestored(false)
    setWorldwide(false)
    setError('')
    if (addressMode) setAddress(value); else setInput(value)
  }
  function enterAddress() {
    setAddressName(failure?.name || '')
    setAddress(failure?.address || '')
    setSuggestionFailed(false)
    setAddressMode(true)
    setResults(undefined)
    setSuggestions([])
    setFailure(undefined)
    setRestored(false)
    setWorldwide(false)
  }
  const range = countries.slice(0, 2).map(code => countryName(code)).join('、') +
    (countries.length > 2 ? ' 等 ' + countries.length + ' 國' : '')
  const expandScope = formal && !!range && !worldwide
  if (adjusting) {
    const instruction = '拖動地圖，將正確位置移到準星下方。'
    const workspace = map?.getContainer().closest('.trip-workspace')
    return <section className="place-search">
    {workspace && createPortal(<p className="adjust-map-help">{instruction}</p>, workspace)}
    <p className="adjust-sidebar-help">{instruction}</p>
    <div className="adjust-distance"><span>距原位置 {adjustmentDistance}</span>
      {directAdjustment && <ActionButton className="ui-text" onClick={() => {
        setDirectAdjustment(false)
        setAdjusting(false)
        reselect()
      }}>改用搜尋或網址</ActionButton>}</div>
    <div className="map-crosshair" aria-hidden="true" />
    <div className="location-actions"><ActionButton onClick={() => directAdjustment ? cancel() : setAdjusting(false)}>取消</ActionButton>
      <ActionButton variant="primary" disabled={!map || (directAdjustment && !online)} onClick={finishAdjusting}>完成</ActionButton></div>
    {directAdjustment && !online && <small>需要網路</small>}
    </section>
  }
  if (pin && results) {
    const workspace = map?.getContainer().closest('.trip-workspace')
    const warn = pin.precision && pin.precision !== '門牌' || pin.source === 'Google Maps 網址（地址定位）'
    const heading = <TopBar className="result-heading" leading={<ActionButton variant="icon" aria-label="返回搜尋" onClick={reselect}><Icon name="back" /></ActionButton>}
      title={<h2>{searched}</h2>} />
    return <section className="place-search location-confirm">
      {heading}
      {map && <SearchPins map={map} rows={results} selected={selected} camera={camera} choose={selectResult} />}
      {workspace && results.length > 1 && createPortal(<ActionButton className="see-all-pins" onClick={() => setCamera({ showAll: true })}>看全部</ActionButton>, workspace)}
      <div className="location-scroll">
        {formal && range && <p className="ui-fine-print">{worldwide ? '所有國家' : '在 ' + range + ' 搜尋'}</p>}
        <ul className="search-results" ref={list}>{results.map((row, index) => <li key={index}>
          <button className="result-select" aria-pressed={index === selected} onClick={() => selectResult(index)}>
            <span className="result-number">{index + 1}</span><ResultLabel place={row} /></button>
          {index === selected && <div className="result-details">
            <p className="result-address">{pin.address || [pin.lat.toFixed(6), pin.lng.toFixed(6)].join(', ')}</p>
            <p>{pin.source}{pin.adjusted ? '（已微調）' : pin.precision && ' · ' + pin.precision}
              {' · '}<a href={googleLink(pin)} target="_blank" rel="noreferrer">在 Google Maps 比對</a></p>
            {warn && !pin.adjusted && <WarningLine>{pin.source === 'Google Maps 網址（城鎮定位）'
              ? '只定位到' + pin.city + '，請調整位置或用 Safari 取得準確網址'
              : '位置可能有偏差，可用「在 Google Maps 比對」比對後微調'}</WarningLine>}
          </div>}
        </li>)}</ul>
        {formal && searchViewbox(bias) && <ActionButton className="ui-text all-countries" disabled={busy}
          onClick={() => search(worldwide, true)}>不限地圖畫面再搜尋</ActionButton>}
        {expandScope && <ActionButton className="ui-text all-countries" disabled={busy} onClick={() => search(true)}>搜尋所有國家</ActionButton>}
      </div>
      {(pin.geocoder || pin.adjusted) &&
        <Attribution photon={pin.geocoder === 'Photon'} nominatim={pin.geocoder === 'Nominatim' || pin.adjusted} />}
      {error && <WarningLine>{error}</WarningLine>}
      <div className="location-actions">
        <ActionButton disabled={busy || !map} onClick={() => {
          if (!online) { setError(offlineHint); return }
          resultScroll.current = list.current?.parentElement?.scrollTop ?? 0
          setAdjusting(true)
        }}>微調位置</ActionButton>
        <ActionButton variant="primary" disabled={busy} onClick={() => void run(async signal => {
          const point = addressMode ? { ...pin, name: addressName, chinese: undefined } : relocate ? pin : await confirmName(pin, signal)
          signal.throwIfAborted()
          confirm(point)
        })}>確認位置</ActionButton>
      </div>
    </section>
  }
  if (failure || results?.length === 0) {
    return <section className="place-search search-failure">
      <TopBar leading={<ActionButton variant="icon" aria-label="返回搜尋" onClick={reselect}><Icon name="back" /></ActionButton>}
        title={<h2>{failure?.title || (expandScope ? '在 ' + range + ' ' : '') + '找不到『' + searched + '』'}</h2>} />
      {failure ? <>
        {failure.name && <p className="read-detail">名稱　{failure.name}</p>}
        {failure.address && <p className="read-detail">地址　{failure.address}</p>}
        <h3>取得含座標的網址（最準確）</h3>
        <ol><li>在 Google Maps App 按「分享」</li><li>選「以 Safari 開啟」</li><li>在 Safari 分享 →「拷貝」，回來貼上</li></ol>
        {failure.name && <ActionButton onClick={() => updateInput(failure.name!)}>用『{failure.name}』搜尋</ActionButton>}
      </> : <>
        <p className="ui-fine-print">試試加上城市名稱，或改用當地語言的名稱。</p>
        {expandScope && <ActionButton variant="primary" disabled={busy} onClick={() => search(true)}>搜尋所有國家</ActionButton>}
      </>}
      <ActionButton onClick={addressMode ? reselect : enterAddress}>用地址建立</ActionButton>
      {!failure && <><details><summary>怎麼取得 Google Maps 網址</summary><p>{safariHint}</p></details><Attribution /></>}
      {error && <WarningLine>{error}</WarningLine>}
    </section>
  }
  const rows = suggestions
  return <section className="place-search" ref={searchPanel}>
    <form className="location-search-bar" onSubmit={event => { event.preventDefault(); search() }}>
      <div className="location-input"><Icon name="search" />
        <input ref={inputField} key={String(addressMode)} autoFocus={!restored} maxLength={2048} type="search"
          value={addressMode ? address : input} autoComplete="off" enterKeyHint="search"
          placeholder={addressMode ? '完整地址' : '名稱、地址或網址'} aria-label={addressMode ? '完整地址' : '名稱、地址或 Google Maps 網址'}
          onChange={event => updateInput(event.target.value)} />
        {(addressMode ? address : input) && <ActionButton variant="icon" aria-label="清除輸入" onClick={() => {
          updateInput('')
          inputField.current?.focus()
        }}><Icon name="close" /></ActionButton>}
      </div>
      <ActionButton className="ui-text" onClick={() => {
        if (addressMode) { setAddressMode(false); setResults(undefined); setRestored(false); setError('') }
        else cancel()
      }}>取消</ActionButton>
    </form>
    {!online && <p className="ui-fine-print">搜尋需要網路</p>}
    {!text && !addressMode && <div className="ui-fine-print"><p>可以輸入：</p><ul className="location-examples">
      <li>地點名稱（展館、車站）</li><li>Google Maps 網址（含分享短網址）</li><li>街道地址（可加城市名）</li></ul></div>}
    {busy && <p role="status">{mapsUrl && !addressMode ? '正在讀取 Google Maps 網址…' : '查詢中…'}</p>}
    {error && <p role="alert">{error}</p>}
    {!busy && online && suggestionFailed && <p className="ui-fine-print" role="status">打字建議暫時無法使用，按搜尋鍵看完整結果</p>}
    {!busy && rows.length > 0 && <>
      <ul className="search-results">{rows.map((row, index) => <li key={index}>
        <button className="result-select" onClick={() => online ? choose(row) : setError(offlineHint)}><ResultLabel place={row} /></button>
      </li>)}<li><ActionButton className="ui-text" onClick={() => search()}>沒看到？看完整搜尋結果</ActionButton></li></ul>
      <Attribution photon />
    </>}
    {!text && !addressMode && <details className="coordinates-entry"><summary>改用座標輸入</summary>
      <form onSubmit={event => {
        event.preventDefault()
        if (!online) { setError(offlineHint); return }
        const fields = new FormData(event.currentTarget)
        const point = coordinates(Number(fields.get('latitude')), Number(fields.get('longitude')))
        if (point) choose({ ...point, name: '', address: '', source: '座標' })
        else setError('請輸入有效的緯度與經度。')
      }}>
        <GroupCard rows>
          <label className="ui-field-row"><span>緯度</span><input name="latitude" type="number" inputMode="decimal" step="any" min="-90" max="90" required /></label>
          <label className="ui-field-row"><span>經度</span><input name="longitude" type="number" inputMode="decimal" step="any" min="-180" max="180" required /></label>
        </GroupCard>
        <button className={!online ? 'needs-network' : ''}>使用座標{!online && <small>需要網路</small>}</button>
      </form>
    </details>}
  </section>
}
