import { listStored, watchArchives } from '../offline/storage'
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, type ComponentType } from 'react'
import type { Map } from 'maplibre-gl'
import { DayControls, DayTabs, useDays, type DayFilter } from '../days/Days'
import { offlineHint, useNetworkMessage, useOnline } from './online'
import { registerWriteNames } from '../firebase/write-notices'
import type { TripEntry } from './data'
import { addPlace, reorderPlaces, updatePlace, watchPlaces, type PlaceEntry, type PlaceFields } from '../places/data'
import { PlaceForm } from '../places/PlaceForm'
import { PlaceDetails, PlaceList } from '../places/PlaceList'
import { nextPlaceOrder, placeGroups, reorderGroup } from '../places/itinerary'
import { reversePlace, type LocationResult } from '../places/search'
import type { MapFocus } from '../map/TripMarkers'
import { ConnectionPanel } from '../legs/ConnectionPanel'
import { deletePlaceWithRoutes, type LegEntry, type OptionEntry } from '../legs/data'
import { PlaceTransport } from '../legs/PlaceTransport'
import { connectionPoints, routePoints } from '../legs/route-view'
import { useRoutes } from '../legs/useRoutes'
import { visibleRoutes } from '../map/route-features'
import { PlacePhotos } from '../photos/PlacePhotos'
import { getPendingPhotoPaths, subscribePendingPhotoPaths } from '../photos/data'

const OfflineMaps = lazy(() => import('../offline/OfflineMaps'))
const PrepareOffline = lazy(() => import('../offline/PrepareOffline'))
const LocationPicker = lazy(() => import('../places/LocationPicker').then(module => ({ default: module.LocationPicker })))
const TripMarkers = lazy(() => import('../map/TripMarkers').then(module => ({ default: module.TripMarkers })))
const TripRoutes = lazy(() => import('../map/TripRoutes').then(module => ({ default: module.TripRoutes })))
const RouteSketch = lazy(() => import('../legs/RouteSketch').then(module => ({ default: module.RouteSketch })))

export function TripWorkspace({ trip, uid, MapView }: {
  trip: TripEntry, uid: string, MapView: ComponentType<{ onReady?: (map: Map) => void, itinerary?: boolean }>,
}) {
  const { days, error, pending: pendingDays } = useDays(trip.id)
  const [filter, setFilter] = useState<DayFilter>({ kind: 'all' })
  const [map, setMap] = useState<Map>()
  const [mode, setMode] = useState<'add' | 'edit' | 'relocate'>()
  const [location, setLocation] = useState<LocationResult>()
  const [sketch, setSketch] = useState<{ legId: string; option?: OptionEntry }>()
  const [relocated, setRelocated] = useState<{ id: string; point: LocationResult }>()
  const reverseRequest = useRef<AbortController>(null)
  const [message, setMessage] = useNetworkMessage()
  const [places, setPlaces] = useState<PlaceEntry[]>()
  const [pending, setPending] = useState(0)
  const [cachedPendingPhotos, setCachedPendingPhotos] = useState<string[]>([])
  const writingPhotos = useSyncExternalStore(subscribePendingPhotoPaths, getPendingPhotoPaths)
  const [placeError, setPlaceError] = useState('')
  const [placeId, setPlaceId] = useState<string>()
  const [focus, setFocus] = useState<MapFocus>()
  const [expanded, setExpanded] = useState(true)
  const [showAllRoutes, setShowAllRoutes] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const [mapCount, setMapCount] = useState<number>()
  useEffect(() => {
    let current = true
    const refresh = () => { void listStored().then(items => { if (current) setMapCount(items.length) }).catch(() => {}) }
    refresh()
    const stop = watchArchives(refresh)
    return () => { current = false; stop() }
  }, [])
  const [mapsOpen, setMapsOpen] = useState(false)
  const [prepareOpen, setPrepareOpen] = useState(false)
  const online = useOnline()
  const editable = trip.status === 'active'
  const routes = useRoutes(trip.id, uid, trip.timezone, places)
  const pendingPhotos = new Set(cachedPendingPhotos)
  for (const path of writingPhotos) if (path.startsWith(`${uid}/trips/${trip.id}/`)) pendingPhotos.add(path.slice(uid.length + 1))
  const pendingChanges = pending + pendingDays + routes.pending + pendingPhotos.size
  useEffect(() => registerWriteNames(path => {
    const [, tripId, kind, id] = path.split('/')
    if (tripId !== trip.id) return
    if (!kind) return '行程 ' + trip.name
    if (kind === 'places') return '地點 ' + (routes.placeById.get(id)?.name ?? id)
    if (kind === 'days') return '天數 ' + (days?.find(day => day.id === id)?.title ?? id)
    if (kind === 'legs') {
      const [from, to] = id.split('_')
      return '連線 ' + (routes.placeById.get(from)?.name ?? from) + ' → ' + (routes.placeById.get(to)?.name ?? to)
    }
    if (kind === 'legOptions') {
      const leg = routes.connections.find(leg => routes.optionsFor(leg.id).some(option => option.id === id))
      if (leg) return '方案 ' + routes.placeById.get(leg.fromPlaceId)?.name + ' → ' + routes.placeById.get(leg.toPlaceId)?.name + '（' + id + '）'
    }
  }), [trip, days, routes])
  const sketchLeg = sketch?.legId === routes.openLeg?.id && editable ? routes.openLeg : undefined
  const editing = !!mode || !!sketchLeg
  const startId = routes.start?.id
  const chooseDestination = routes.choose
  const openRoute = routes.open
  const selected = filter.kind === 'day' ? days?.find(day => day.id === filter.id) : undefined
  const activeFilter = selected || filter.kind !== 'day' ? filter : { kind: 'all' } as const
  const kind = activeFilter.kind
  const groups = useMemo(() => placeGroups(places ?? [], days ?? [], selected ?
    { kind: 'day', id: selected.id } : { kind: kind === 'day' ? 'all' : kind }), [places, days, kind, selected])
  const place = mode === 'edit' || mode === 'relocate' ? places?.find(item => item.id === placeId) :
    groups.flatMap(group => group.rows).find(row => row.place.id === placeId)?.place
  const visibleIds = useMemo(() => new Set(groups.flatMap(group => group.rows.map(row => row.place.id))), [groups])
  const mapRoutes = editing ? [] : visibleRoutes(routes.connections, visibleIds, kind === 'day' || showAllRoutes, place?.id)
    .map(leg => ({
      leg, from: routes.placeById.get(leg.fromPlaceId)!, to: routes.placeById.get(leg.toPlaceId)!,
      options: routes.optionsFor(leg.id), expanded: leg.id === routes.openId,
      previews: routes.results?.legId === leg.id ? routes.results.visiblePreviews : [],
    }))

  useEffect(() => watchPlaces(trip.id, (items, queued) => { setPlaces(items); setPending(queued) },
    retrying => setPlaceError(retrying ? '地點正在重新連線…' : '')), [trip.id])
  useEffect(() => () => reverseRequest.current?.abort(), [trip.id])
  const openLegId = routes.openLeg?.id
  const revealConnection = useEffectEvent(() => {
    const leg = routes.openLeg
    if (!leg) return
    if (!visibleIds.has(leg.fromPlaceId) || !visibleIds.has(leg.toPlaceId)) setFilter({ kind: 'all' })
    if (placeId !== leg.fromPlaceId && placeId !== leg.toPlaceId) setPlaceId(leg.fromPlaceId)
    frameConnection(leg)
    panel.current?.querySelector('.route-panel')?.scrollIntoView({ block: 'nearest' })
  })
  useEffect(() => {
    if (openLegId) revealConnection()
  }, [openLegId])
  const resultsFetchedAt = routes.results?.fetchedAt
  const resultsExpanded = routes.results?.showOther
  const variantsExpanded = routes.results?.expandedVariants
  const frameResults = useEffectEvent(() => {
    if (!routes.openLeg || !routes.results || editing) return
    const points = routes.results.visiblePreviews.flatMap(option =>
      option.segments.flatMap(segment => routePoints(segment.polyline)))
    if (points.length) frameConnection(routes.openLeg, points)
  })
  useEffect(() => {
    if (resultsFetchedAt) frameResults()
  }, [resultsFetchedAt, resultsExpanded, variantsExpanded])
  useEffect(() => {
    if (resultsFetchedAt) panel.current?.querySelector('.route-results h3')?.scrollIntoView({ block: 'nearest' })
  }, [resultsFetchedAt])
  const selectMarker = useCallback((item: PlaceEntry) => {
    if (startId) { chooseDestination(item); return }
    openRoute(undefined)
    setExpanded(true)
    setPlaceId(item.id)
    requestAnimationFrame(() => panel.current?.querySelector(`[data-place-id="${CSS.escape(item.id)}"]`)
      ?.scrollIntoView({ block: 'nearest' }))
    setFocus({ place: item })
  }, [startId, chooseDestination, openRoute])
  function selectRow(item: PlaceEntry) {
    if (startId) { chooseDestination(item); return }
    openRoute(undefined)
    setPlaceId(item.id)
    setFocus({ place: item })
    requestAnimationFrame(() => panel.current?.querySelector('.place-detail')?.scrollIntoView({ block: 'nearest' }))
  }
  function frameConnection(leg: LegEntry, extra: ReturnType<typeof routePoints> = []) {
    const from = routes.placeById.get(leg.fromPlaceId)
    const to = routes.placeById.get(leg.toPlaceId)
    if (!from || !to) return
    setFocus({ route: connectionPoints(leg, routes.optionsFor(leg.id), from, to).concat(extra) })
  }
  function openConnection(leg: LegEntry) {
    if (routes.openId === leg.id) frameConnection(leg)
    routes.open(leg.id)
    setExpanded(true)
    requestAnimationFrame(() => panel.current?.querySelector('.route-panel')?.scrollIntoView({ block: 'nearest' }))
  }
  function closeEditor() { setMode(undefined); setLocation(undefined) }
  function saveRelocation(place: PlaceEntry, point: LocationResult, reverseAddress: boolean) {
    if (!navigator.onLine) { setMessage(offlineHint); return }
    write(updatePlace(trip.id, place.id, uid, { lat: point.lat, lng: point.lng }))
    const updated = { id: place.id, point }
    setRelocated(updated)
    setFocus({ place: point })
    closeEditor()
    reverseRequest.current?.abort()
    if (!reverseAddress) return
    const controller = new AbortController()
    reverseRequest.current = controller
    void reversePlace(point, controller.signal).then(address => {
      if (!controller.signal.aborted) setRelocated(current => current === updated ? { ...updated, point: { ...point, address } } : current)
    }).catch(() => {})
  }
  function chooseDay(next: DayFilter) {
    if (!startId) openRoute(undefined)
    setFilter(next)
    setPlaceId(undefined)
    setExpanded(true)
  }
  function write(operation: Promise<void>, failure = '無法儲存地點，請確認行程權限後重試。') {
    setMessage('')
    void operation.catch(() => setMessage(failure))
  }
  function networkAction(operation: () => void) {
    setMessage(online ? '' : offlineHint)
    if (online) operation()
  }
  function move(id: string | null) {
    if (!place) return
    write(updatePlace(trip.id, place.id, uid, place.category === 'lodging' ? { checkInDate: null, checkOutDate: null } :
      { dayId: id, order: nextPlaceOrder(places ?? [], id) }))
    setFilter(id ? { kind: 'day', id } : { kind: 'candidates' })
  }
  async function saveNew(fields: PlaceFields) {
    if (!navigator.onLine) throw new Error(offlineHint)
    const id = await addPlace(trip.id, uid, { ...fields, order: nextPlaceOrder(places ?? [], fields.dayId) })
    if (fields.category === 'lodging') setFilter({ kind: fields.checkInDate ? 'all' : 'candidates' })
    else setFilter(fields.dayId ? { kind: 'day', id: fields.dayId } : { kind: 'candidates' })
    setPlaceId(id)
    setFocus({ place: fields })
    closeEditor()
  }
  async function saveEdit(fields: PlaceFields, initial: PlaceFields) {
    if (!place) throw new Error('missing')
    const patch = Object.fromEntries(Object.entries(fields).filter(([key, value]) =>
      key === 'links' ? JSON.stringify(value) !== JSON.stringify(initial.links) : initial[key as keyof PlaceFields] !== value)) as Partial<PlaceFields>
    if (fields.category !== 'lodging' && ('dayId' in patch || 'category' in patch && initial.category === 'lodging')) {
      patch.order = nextPlaceOrder(places ?? [], fields.dayId)
    }
    if ('dayId' in patch || 'category' in patch || 'checkInDate' in patch || 'checkOutDate' in patch) setFilter({ kind: 'all' })
    write(updatePlace(trip.id, place.id, uid, patch))
    closeEditor()
  }
  return <main className={'trip-workspace' + (expanded ? '' : ' panel-collapsed')}>
    <aside ref={panel} className="trip-panel" aria-label="行程安排">
      <header><a href="/">我的行程</a><h1>{trip.name}</h1>{online ? <a href={'/trips/' + trip.id + '/settings'}>行程設定</a>
        : <button className="needs-network" aria-disabled="true" onClick={() => setMessage(offlineHint)}>行程設定</button>}
        <button className="panel-toggle" aria-expanded={expanded} aria-controls="trip-panel-content"
          onClick={() => setExpanded(value => !value)}>{expanded ? '收合' : '展開'}</button>
      </header>
      {error && <p role="alert">{error}</p>}
      {placeError && <p role="alert">{placeError}</p>}
      {routes.error && <p role="alert">{routes.error}</p>}
      <div className="buttons">
        <button onClick={() => setMapsOpen(value => !value)} aria-expanded={mapsOpen}>離線地圖</button>
        <button className={!online ? 'needs-network' : ''} aria-disabled={!online} aria-expanded={prepareOpen}
          onClick={() => networkAction(() => setPrepareOpen(true))}>準備離線</button>
      </div>
      {mapsOpen && <Suspense fallback={<p>正在開啟離線地圖…</p>}><OfflineMaps trip={trip} uid={uid} close={() => setMapsOpen(false)} /></Suspense>}
      {prepareOpen && <Suspense fallback={<p>正在開啟準備離線…</p>}><PrepareOffline tripId={trip.id}
        owner={uid === trip.ownerUid} online={online} close={() => setPrepareOpen(false)} openMaps={() => setMapsOpen(true)} /></Suspense>}
      {message && <p role="status">{message}</p>}
      {routes.message && <p role="status">{routes.message}</p>}
      {days && !editing && <DayTabs days={days} filter={activeFilter} choose={chooseDay} />}
      <div id="trip-panel-content">
      {days && places && !editing && kind !== 'day' && <label className="all-routes-toggle">
        <input type="checkbox" checked={showAllRoutes} onChange={event => setShowAllRoutes(event.target.checked)} />顯示所有路線
      </label>}
      {sketchLeg && <Suspense fallback={<p>正在開啟描線…</p>}>
        <RouteSketch map={map} from={routes.placeById.get(sketchLeg.fromPlaceId)!}
          to={routes.placeById.get(sketchLeg.toPlaceId)!} option={sketch?.option} cancel={() => setSketch(undefined)}
          save={(fields, manual) => {
            if (manual) routes.saveManual(sketchLeg, { ...fields, ...manual })
            else if (sketch?.option) routes.saveRouteEdit(sketch.option, fields)
            setSketch(undefined)
          }} />
      </Suspense>}
      {days && places && !sketchLeg && (mode ? <>
        <h2>{mode === 'edit' ? '編輯地點' : mode === 'relocate' ? '重新定位' : '新增地點'}</h2>
        {mode === 'edit' && place ? <PlaceForm key={place.id} days={days}
          initial={place} save={saveEdit} cancel={closeEditor} editing /> : location && mode === 'add' ? <PlaceForm days={days} initial={{
          name: [location.chinese !== location.name ? location.chinese : '', location.name].filter(Boolean).join(' ').slice(0, 200),
          lat: location.lat, lng: location.lng, category: 'sight', dayId: selected?.id ?? null,
          order: 0, plannedTime: null, stayMinutes: null, hours: '', price: '', note: '',
          links: [], checkInDate: null, checkOutDate: null,
        }} save={saveNew} cancel={closeEditor} /> : mode !== 'add' && !place ?
          <button onClick={closeEditor}>返回地點清單</button> : <Suspense fallback={<p>正在開啟地點搜尋…</p>}>
          <LocationPicker map={map} online={online} relocate={mode === 'relocate' ? place : undefined} confirm={(point, reverseAddress = false) => {
            if (mode !== 'relocate' || !place) { setLocation(point); return }
            saveRelocation(place, point, reverseAddress)
          }} cancel={closeEditor} />
        </Suspense>}
      </> : <>
        <DayControls key={selected?.id ?? 'all'} trip={trip} uid={uid} days={days} selected={selected} online={online} choose={chooseDay} />
        {editable && <button className={online ? 'primary add-place' : 'needs-network add-place'}
          onClick={() => networkAction(() => setMode('add'))}>新增地點</button>}
        {startId && <section className="place-detail route-picker" aria-label="選擇目的地">
          <header><h2>選擇目的地</h2><button onClick={() => openRoute(undefined)}>取消</button></header>
          <p>從 {routes.start?.name} 出發</p>
          <label>所有地點<select value="" disabled={routes.busy} onChange={event => {
            const destination = routes.placeById.get(event.target.value)
            if (destination) chooseDestination(destination)
          }}>
            <option value="" disabled>選擇目的地</option>
            {places.filter(item => item.id !== startId).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
        </section>}
        {routes.openLeg && !startId && <ConnectionPanel key={routes.openLeg.id} routes={routes} leg={routes.openLeg}
          from={routes.placeById.get(routes.openLeg.fromPlaceId)!} to={routes.placeById.get(routes.openLeg.toPlaceId)!}
          fallbackTimezone={trip.timezone} editable={editable} online={online}
          sketch={option => setSketch({ legId: routes.openLeg!.id, option })} />}
        {place && !startId && <PlaceDetails key={place.id} place={place} days={days} editable={editable} online={online} move={move}
          location={relocated?.id === place.id && relocated.point.lat === place.lat && relocated.point.lng === place.lng ? relocated.point : undefined}
          edit={() => setMode('edit')} relocate={() => networkAction(() => setMode('relocate'))} close={() => setPlaceId(undefined)}
          remove={() => networkAction(() => {
            if (window.confirm(`確定刪除「${place.name}」及其照片、連線與方案？`)) write(deletePlaceWithRoutes(trip.id, place.id), '無法刪除地點，請稍後重試。')
          })}>
          <PlacePhotos tripId={trip.id} placeId={place.id} place={place.name} editable={editable} online={online}
            owner={uid === trip.ownerUid} pendingChanged={setCachedPendingPhotos} />
          <PlaceTransport place={place} days={days} routes={routes} editable={editable} open={openConnection} />
        </PlaceDetails>}
        <PlaceList groups={groups} editable={editable && !startId} selected={placeId} select={selectRow}
          reorder={(rows, from, to) => {
            const changes = reorderGroup(rows, from, to)
            if (changes.length) write(reorderPlaces(trip.id, uid, changes), '無法調整地點順序，請稍後重試。')
          }} />
      </>)}
      </div>
    </aside>
    <div className="trip-map"><Suspense fallback={<p>正在開啟地圖…</p>}><MapView onReady={setMap} itinerary /></Suspense>
      {map && days && places && <Suspense fallback={null}>
        <TripMarkers map={map} groups={groups} filter={selected?.id ? 'day:' + selected.id : kind}
          focus={focus} selected={placeId} picking={mode === 'add' || mode === 'relocate' || !!sketchLeg} select={selectMarker} />
        <TripRoutes map={map} routes={mapRoutes} disabled={editing || !!startId} select={id => {
          const leg = routes.connections.find(item => item.id === id)
          if (leg && routes.openId !== id) openConnection(leg)
        }} />
      </Suspense>}
      <span className="trip-network" role="status">{online ? '線上' : '離線'} · 離線地圖：{mapCount === undefined ? '讀取中' : mapCount ? '已下載 ' + mapCount + ' 張' : '未下載'}{pendingChanges ?
        ` · 有 ${pendingChanges} 筆未同步變更` : ''}</span>
    </div>
  </main>
}
