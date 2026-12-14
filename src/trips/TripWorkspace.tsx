import { listStored, readBlob, watchArchives } from '../offline/storage'
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType } from 'react'
import { FormDismissContext, type FormExit } from '../ui/form-dismiss'
import { formatDateRange } from '../ui/date-label'
import { flushSync } from 'react-dom'
import type { Map } from 'maplibre-gl'
import { DayTabs, useDayControls, useDays, type DayFilter } from '../days/Days'
import { offlineHint, useNetworkMessage, useOnline } from './online'
import { registerWriteNames } from '../firebase/write-notices'
import type { TripEntry } from './data'
import { addPlace, reorderPlaces, updatePlace, watchPlaces, type PlaceEntry, type PlaceFields } from '../places/data'
import { PlaceForm } from '../places/PlaceForm'
import { PlaceDetails, PlaceList } from '../places/PlaceList'
import { nextPlaceOrder, placeGroups, reorderGroup } from '../places/itinerary'
import type { LocationResult } from '../places/search'
import type { PickerStage } from '../places/LocationPicker'
import type { MapFocus } from '../map/TripMarkers'
import { ConnectionPanel, RouteSources } from '../legs/ConnectionPanel'
import { deletePlaceWithRoutes, type LegEntry, type OptionEntry } from '../legs/data'
import { PlaceTransport } from '../legs/PlaceTransport'
import { connectionPoints, routePoints } from '../legs/route-view'
import { useRoutes } from '../legs/useRoutes'
import { visibleRoutes } from '../map/route-features'
import { PlacePhotos } from '../photos/PlacePhotos'
import { getPendingPhotoPaths, subscribePendingPhotoPaths } from '../photos/data'
import { isRegionList } from '../offline/regions'
import { ActionButton, Icon, MoreMenu, TopBar, WarningLine } from '../ui/controls'
import { readEditMode, saveEditMode } from './edit-mode'
import { TripPanel, type PanelHeight } from './TripPanel'
import { TripStatus } from './TripStatus'
import { dismissTip, readSeenTips, tipText } from './tips'

const OfflineMaps = lazy(() => import('../offline/OfflineMaps'))
const PrepareOffline = lazy(() => import('../offline/PrepareOffline'))
let loadedPicker: typeof import('../places/LocationPicker').LocationPicker | undefined
async function loadPicker() {
  const { LocationPicker } = await import('../places/LocationPicker')
  loadedPicker = LocationPicker
  return { default: LocationPicker }
}
const LazyLocationPicker = lazy(loadPicker)
const TripMarkers = lazy(() => import('../map/TripMarkers').then(module => ({ default: module.TripMarkers })))
const TripRoutes = lazy(() => import('../map/TripRoutes').then(module => ({ default: module.TripRoutes })))
const RouteSketch = lazy(() => import('../legs/RouteSketch').then(module => ({ default: module.RouteSketch })))

export function TripWorkspace({ trip, uid, MapView, notice, restoreError }: {
  trip: TripEntry, uid: string, MapView: ComponentType<{ onReady?: (map: Map) => void, itinerary?: boolean }>,
  notice?: string, restoreError?: string,
}) {
  const { days, error, pending: pendingDays } = useDays(trip.id)
  const [filter, setFilter] = useState<DayFilter>({ kind: 'all' })
  const [map, setMap] = useState<Map>()
  const [mode, setMode] = useState<'add' | 'edit' | 'relocate'>()
  const [location, setLocation] = useState<LocationResult>()
  const [sketch, setSketch] = useState<{ legId: string; option?: OptionEntry }>()
  const [pickerStage, setPickerStage] = useState<PickerStage>('search')
  const pickerComponent = useRef(loadedPicker ?? LazyLocationPicker)
  const standalone = document.documentElement.hasAttribute('data-standalone')
  const [message, setMessage] = useNetworkMessage()
  const [relocatedPlaceId, setRelocatedPlaceId] = useState<string>()
  const [places, setPlaces] = useState<PlaceEntry[]>()
  const [pending, setPending] = useState(0)
  const [cachedPendingPhotos, setCachedPendingPhotos] = useState<string[]>([])
  const writingPhotos = useSyncExternalStore(subscribePendingPhotoPaths, getPendingPhotoPaths)
  const [placeError, setPlaceError] = useState('')
  const [placeId, setPlaceId] = useState<string>()
  const [focus, setFocus] = useState<MapFocus>()
  const [panelHeight, setPanelHeight] = useState<PanelHeight>('half')
  const [editMode, setEditMode] = useState(readEditMode)
  const [seenTips, setSeenTips] = useState(readSeenTips)
  const [showAllRoutes, setShowAllRoutes] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const formGuards = useRef(new Set<FormExit>())
  const guardExit = useCallback<FormExit>(leave => {
    const guard = Array.from(formGuards.current).at(-1)
    if (guard) guard(leave)
    else leave()
  }, [])
  const online = useOnline()
  const [archives, setArchives] = useState<Set<string> | null>()
  useEffect(() => {
    let request = 0
    const refresh = () => {
      const version = ++request
      void listStored().then(async items => {
        const files = await Promise.all(items.map(item => online ? item.region.file :
          readBlob(item).then(() => item.region.file, () => undefined)))
        if (request === version) setArchives(new Set(files.filter(file => file !== undefined)))
      }).catch(() => { if (request === version) setArchives(null) })
    }
    refresh()
    const stop = watchArchives(refresh)
    return () => { request++; stop() }
  }, [online])
  const [mapsOpen, setMapsOpen] = useState(false)
  const [prepareOpen, setPrepareOpen] = useState(false)
  const editable = trip.status === 'active'
  const canEdit = editable && editMode
  useEffect(() => {
    if (!standalone || !editable || loadedPicker) return
    const preload = () => { void loadPicker().catch(() => {}) }
    if (typeof window.requestIdleCallback === 'function') {
      const idle = window.requestIdleCallback(preload, { timeout: 500 })
      return () => window.cancelIdleCallback(idle)
    }
    const timer = window.setTimeout(preload, 0)
    return () => window.clearTimeout(timer)
  }, [standalone, editable])
  const regions = isRegionList(trip.offlineRegions) ? trip.offlineRegions : []
  const mapCount = regions.filter(region => archives?.has(region.file)).length
  const offlineMaps = archives === undefined ? '正在檢查離線地圖' : archives === null ? '無法檢查離線地圖'
    : !mapCount ? '無可用離線地圖' : `離線地圖 ${mapCount}/${regions.length} 可用`
  const routes = useRoutes(trip.id, uid, trip.timezone, places)
  const pendingPhotos = new Set(cachedPendingPhotos)
  for (const path of writingPhotos) if (path.startsWith(`${uid}/trips/${trip.id}/`)) pendingPhotos.add(path.slice(uid.length + 1))
  const pendingChanges = pending + pendingDays + routes.pending + pendingPhotos.size
  useEffect(() => registerWriteNames(path => {
    const [, tripId, kind, id] = path.split('/')
    if (tripId !== trip.id) return
    if (!kind) return '行程 ' + trip.name
    if (kind === 'places') return '地點 ' + (routes.placeById.get(id)?.name ?? id)
    if (kind === 'days') return '天 ' + (days?.find(day => day.id === id)?.title ?? id)
    if (kind === 'legs') {
      const [from, to] = id.split('_')
      return '連線 ' + (routes.placeById.get(from)?.name ?? from) + ' → ' + (routes.placeById.get(to)?.name ?? to)
    }
    if (kind === 'legOptions') {
      const leg = routes.connections.find(leg => routes.optionsFor(leg.id).some(option => option.id === id))
      if (leg) return '方案 ' + routes.placeById.get(leg.fromPlaceId)?.name + ' → ' + routes.placeById.get(leg.toPlaceId)?.name + '（' + id + '）'
    }
  }), [trip, days, routes])
  const sketchLeg = sketch?.legId === routes.openLeg?.id && canEdit ? routes.openLeg : undefined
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
  const mapRoutes = editing ? [] : visibleRoutes(routes.connections, visibleIds, kind === 'day' || showAllRoutes,
    place?.id ?? routes.openLeg?.fromPlaceId)
    .map(leg => ({
      leg, from: routes.placeById.get(leg.fromPlaceId)!, to: routes.placeById.get(leg.toPlaceId)!,
      options: routes.optionsFor(leg.id), expanded: leg.id === routes.openId,
      previews: routes.results?.legId === leg.id ? routes.results.visiblePreviews : [],
    }))

  useEffect(() => watchPlaces(trip.id, (items, queued) => { setPlaces(items); setPending(queued) },
    retrying => setPlaceError(retrying ? '地點正在重新連線…' : '')), [trip.id])
  const openLegId = routes.openLeg?.id
  const revealConnection = useEffectEvent(() => {
    const leg = routes.openLeg
    if (!leg) return
    if (!visibleIds.has(leg.fromPlaceId) || !visibleIds.has(leg.toPlaceId)) setFilter({ kind: 'all' })
    setPanelHeight('half')
    frameConnection(leg)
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
    if (resultsFetchedAt) setPanelHeight('half')
  }, [resultsFetchedAt])
  const selectPlace = useCallback((item: PlaceEntry) => {
    if (startId) { chooseDestination(item); return }
    openRoute(undefined)
    setPanelHeight('half')
    setPlaceId(item.id)
    setFocus({ place: item })
  }, [startId, chooseDestination, openRoute])
  function frameConnection(leg: LegEntry, extra: ReturnType<typeof routePoints> = []) {
    const from = routes.placeById.get(leg.fromPlaceId)
    const to = routes.placeById.get(leg.toPlaceId)
    if (!from || !to) return
    setFocus({ route: connectionPoints(leg, routes.optionsFor(leg.id), from, to).concat(extra) })
  }
  function openConnection(leg: LegEntry) {
    guardExit(() => {
      if (routes.openId === leg.id) frameConnection(leg)
      routes.open(leg.id)
      dayControls.reset()
    })
  }
  function closeEditor() { setMode(undefined); setLocation(undefined); setPickerStage('search') }
  function saveRelocation(place: PlaceEntry, point: LocationResult) {
    if (!navigator.onLine) { setMessage(offlineHint); return }
    void updatePlace(trip.id, place.id, uid, { lat: point.lat, lng: point.lng }).then(() => {
      setRelocatedPlaceId(place.id)
    }, () => setMessage('無法儲存地點，請確認行程權限後重試。'))
    setFocus({ place: point })
    closeEditor()
  }
  function chooseDay(next: DayFilter) {
    dayControls.reset()
    if (!startId) openRoute(undefined)
    setFilter(next)
    setPlaceId(undefined)
    setFocus(undefined)
  }
  const dayControls = useDayControls({ trip, uid, days: days ?? [], selected, online, editing: canEdit && !startId, choose: chooseDay, guardExit,
    reveal: () => setPanelHeight(height => height === 'collapsed' ? 'half' : height) })
  function write(operation: Promise<void>, failure = '無法儲存地點，請確認行程權限後重試。') {
    setMessage('')
    void operation.catch(() => setMessage(failure))
  }
  function networkAction(operation: () => void) {
    setMessage(online ? '' : offlineHint)
    if (online) operation()
  }
  function addLocation() {
    pickerComponent.current = loadedPicker ?? LazyLocationPicker
    const open = () => {
      if (!canEdit) toggleEdit()
      dayControls.reset()
      setPanelHeight('half')
      setMode('add')
    }
    // iOS needs the real input to mount and focus within the original tap.
    if (standalone && loadedPicker) flushSync(open)
    else open()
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
  const leg = routes.openLeg
  const from = leg && routes.placeById.get(leg.fromPlaceId)
  const to = leg && routes.placeById.get(leg.toPlaceId)
  const layer = mapsOpen ? 'maps' : prepareOpen ? 'prepare' : editing ? 'editor' : startId ? 'destination'
    : routes.results ? 'results' : leg ? 'connection' : place ? 'place' : 'list'
  const shownPlaceId = layer === 'place' ? place?.id : undefined
  useEffect(() => {
    if (relocatedPlaceId && relocatedPlaceId !== shownPlaceId) setRelocatedPlaceId(undefined)
  }, [relocatedPlaceId, shownPlaceId])
  const tool = sketchLeg ? 'sketch' : mode === 'edit' || mode === 'add' && location ? 'form' : mode ? pickerStage : undefined
  const listView = layer === 'list'
  const emptyTrip = places?.length === 0
  const tip = layer === 'connection' && !seenTips.has('connection') ? 'connection'
    : listView && uid !== trip.ownerUid && !seenTips.has('companion') ? 'companion'
    : listView && canEdit && !seenTips.has('edit') ? 'edit' : undefined
  const tipCard = tip && <aside className="trip-tip" aria-label="快速提示">
    <p>{tipText[tip]}</p>
    <ActionButton variant="small" onClick={() => setSeenTips(dismissTip(seenTips, tip))}>知道了</ActionButton>
  </aside>
  useLayoutEffect(() => {
    const body = panel.current?.querySelector('.trip-panel-scroll')
    if (body) body.scrollTop = 0
  }, [layer, placeId, openLegId, kind, selected?.id])
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    const workspace = panel.current?.parentElement
    const scroll = panel.current?.querySelector<HTMLElement>('.trip-panel-scroll')
    if (!standalone || !workspace || !scroll || !viewport || (tool !== 'search' && tool !== 'form')) return
    const resize = () => {
      // Keep the panel background at 100vh and shorten only its scroll area for the keyboard.
      const focused = document.activeElement
      const keyboard = viewport.scale === 1 && workspace.clientHeight - viewport.height > 100 &&
        focused instanceof HTMLElement && scroll.contains(focused) && focused.matches('input, textarea')
      const bottom = viewport.offsetTop + viewport.height
      const space = keyboard ? Math.max(0, workspace.getBoundingClientRect().bottom - bottom) : 0
      workspace.style.setProperty('--keyboard-space', `${space}px`)
      if (keyboard) {
        const overlap = focused.getBoundingClientRect().bottom - Math.min(bottom, scroll.getBoundingClientRect().bottom)
        if (overlap > 0) scroll.scrollTop += overlap + 8
      }
    }
    resize()
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', resize)
    return () => {
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', resize)
      workspace.style.removeProperty('--keyboard-space')
    }
  }, [standalone, tool])

  const closePlace = () => { setPlaceId(undefined); setFocus(undefined); setPanelHeight('half') }
  const closeConnection = () => { openRoute(undefined); setFocus(place && { place }); setPanelHeight('half') }
  const closeResults = () => {
    if (!leg) return
    openRoute(leg.id)
    frameConnection(leg)
    setPanelHeight('half')
  }
  function toggleEdit() {
    const next = !canEdit
    saveEditMode(next)
    setEditMode(next)
    if (!next) {
      dayControls.reset()
      closeEditor()
      setSketch(undefined)
      if (startId) closeConnection()
    }
  }
  function showPanel(action: () => void) {
    setPanelHeight(height => height === 'collapsed' ? 'half' : height)
    action()
  }
  function openOfflinePage(open: () => void) {
    const discarding = formGuards.current.size > 0
    guardExit(() => showPanel(() => {
      if (discarding) {
        closeEditor()
        dayControls.reset()
        openRoute(undefined)
        setSketch(undefined)
      }
      open()
    }))
  }
  const tripSettings = '/trips/' + trip.id + '/settings'
  function networkLink(label: string, href: string) {
    return online ? <a href={href}>{label}</a> : <button className="needs-network" aria-disabled="true"
      onClick={() => showPanel(() => networkAction(() => {}))}>{label}<small>需要網路</small></button>
  }
  const date = formatDateRange(trip.startDate, trip.endDate)
  const subpanel = layer === 'results' ? { title: routes.results?.window.basis === 'now' ? '現在出發' : '大眾運輸', close: closeResults, back: '返回連線' }
    : undefined
  const hasRouteSources = layer === 'connection' || layer === 'results'
  const LocationPicker = pickerComponent.current
  return <FormDismissContext.Provider value={formGuards}><main className="trip-workspace" data-panel-height={panelHeight} data-tool={tool} data-route-sources={hasRouteSources || undefined}
    data-map-tool={tool === 'confirm' || tool === 'adjust' || undefined}>
    <div className="trip-heading" onClickCapture={event => {
      const link = (event.target as Element).closest<HTMLAnchorElement>('a[href]')
      if (!formGuards.current.size || !link || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      event.preventDefault()
      guardExit(() => window.location.assign(link.href))
    }}><TopBar className={'trip-header' + (canEdit ? ' is-editing' : '')}
      leading={<a className="ui-button ui-icon-button" href="/" aria-label="返回我的行程"><Icon name="back" /></a>}
      title={<h1 title={trip.name}>{trip.name}</h1>} subtitle={<>
        <span className="trip-date">{date}</span>
        {!editable ? <strong>已封存 · 唯讀</strong> : canEdit && <strong>編輯中</strong>}
      </>}
      actions={<div className="trip-header-actions">
        {editable && (canEdit ? <ActionButton className="trip-mode-done" onClick={() => guardExit(toggleEdit)}>完成</ActionButton> :
          <ActionButton variant="icon" aria-label="編輯行程內容" onClick={toggleEdit}><Icon name="pencil" /></ActionButton>)}
        <MoreMenu label="行程選單">
          {networkLink('行程設定', tripSettings)}
          <button onClick={() => openOfflinePage(() => setMapsOpen(true))}>離線地圖</button>
          <button className={!online ? 'needs-network' : ''} aria-disabled={!online}
            onClick={() => networkAction(() => openOfflinePage(() => setPrepareOpen(true)))}>準備離線{!online && <small>需要網路</small>}</button>
          {editable && uid === trip.ownerUid && networkLink('邀請旅伴', tripSettings + '#invite-traveler')}
        </MoreMenu>
      </div>} />
      {restoreError && <WarningLine>{restoreError}</WarningLine>}
    </div>
    <TripPanel panel={panel} height={panelHeight} change={setPanelHeight} layer={layer} fixed={!!tool}
      top={listView && days ? <DayTabs days={days} filter={activeFilter} choose={next => guardExit(() => chooseDay(next))}
        actions={dayControls.actions} add={dayControls.add} /> : subpanel &&
        <TopBar className="trip-panel-bar" leading={<ActionButton variant="icon" aria-label={subpanel.back} onClick={subpanel.close}>
          <Icon name="back" /></ActionButton>} title={<h2>{subpanel.title}</h2>} />}
      footer={hasRouteSources ? <RouteSources /> : listView && editable && (canEdit || emptyTrip) && days && places && <ActionButton variant="primary"
        className={!online ? 'needs-network' : ''} aria-disabled={!online}
        onClick={() => networkAction(() => guardExit(() => { dayControls.reset(); addLocation() }))}>
        新增地點{!online && <small>需要網路</small>}
      </ActionButton>}>
      {notice && <p role="status">{notice}</p>}
      {[error, placeError, routes.error].filter(Boolean).map(text => <p role="alert" key={text}>{text}</p>)}
      {message && <p role="status">{message}</p>}
      {shownPlaceId && shownPlaceId === relocatedPlaceId && <p role="status">已更新位置</p>}
      {routes.message && <p role="status">{routes.message}</p>}
      {listView && tipCard}
      {mapsOpen && <Suspense fallback={<p>正在開啟離線地圖…</p>}><OfflineMaps trip={trip} uid={uid} onMap close={() => setMapsOpen(false)} /></Suspense>}
      {prepareOpen && <div hidden={mapsOpen}><Suspense fallback={<p>正在開啟準備離線…</p>}><PrepareOffline tripId={trip.id}
        owner={uid === trip.ownerUid} online={online} close={() => setPrepareOpen(false)} openMaps={() => setMapsOpen(true)} /></Suspense></div>}
      {!mapsOpen && !prepareOpen && <>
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
        {mode === 'edit' && place ? <PlaceForm key={place.id} days={days}
          initial={place} save={saveEdit} cancel={closeEditor} editing /> : location && mode === 'add' ? <PlaceForm days={days} initial={{
          name: [location.chinese !== location.name ? location.chinese : '', location.name].filter(Boolean).join(' ').slice(0, 200),
          lat: location.lat, lng: location.lng, category: 'sight', dayId: selected?.id ?? null,
          order: 0, plannedTime: null, stayMinutes: null, hours: '', price: '', note: '',
          links: [], checkInDate: null, checkOutDate: null,
        }} save={saveNew} cancel={closeEditor} /> : mode !== 'add' && !place ?
          <button onClick={closeEditor}>返回地點清單</button> : <Suspense fallback={<p>正在開啟地點搜尋…</p>}>
          <LocationPicker map={map} online={online} stageChanged={setPickerStage} relocate={mode === 'relocate' ? place : undefined} confirm={point => {
            if (mode !== 'relocate' || !place) { setLocation(point); return }
            saveRelocation(place, point)
          }} cancel={closeEditor} />
        </Suspense>}
      </> : <>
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
        {leg && from && to && !startId && <ConnectionPanel key={leg.id} routes={routes} leg={leg}
          from={from} to={to} fallbackTimezone={trip.timezone} editable={canEdit} online={online}
          close={closeConnection} backLabel={place ? '返回地點詳情' : '返回地點清單'} tip={tip === 'connection' ? tipCard : undefined}
          sketch={option => { setPanelHeight('half'); setSketch({ legId: leg.id, option }) }} />}
        {layer === 'place' && place && <PlaceDetails key={place.id} place={place} days={days} editable={canEdit} online={online} move={move}
          edit={() => setMode('edit')} relocate={() => networkAction(() => { setPickerStage('adjust'); setMode('relocate') })}
          depart={() => routes.begin(place)} departDisabled={!routes.ready || routes.busy} close={closePlace}
          remove={() => deletePlaceWithRoutes(trip.id, place.id)}>
          {trip.photosPurged ? <section><h3>照片</h3><p>照片已移出，可從 zip 還原</p></section>
            : <PlacePhotos tripId={trip.id} placeId={place.id} place={place.name} editable={canEdit} online={online}
              owner={uid === trip.ownerUid} pendingChanged={setCachedPendingPhotos} />}
          <PlaceTransport place={place} days={days} routes={routes} open={openConnection} />
        </PlaceDetails>}
        {(listView || startId) && <>{listView && dayControls.content}
          {listView && emptyTrip && editable ? <ol className="trip-empty-steps">
            <li>點右上角的鉛筆進入編輯。</li>
            <li>新增一天和地點，也可以貼上 Google Maps 網址。</li>
            <li>在地點按「從這裡出發」查路線。</li>
          </ol> : <PlaceList groups={groups} editable={canEdit && !startId}
          grouped={kind !== 'day' && !startId} select={item => guardExit(() => { dayControls.reset(); selectPlace(item) })}
          emptyMessage={kind === 'day' ? '這天還沒有地點' : '這裡還沒有地點。'}
          reorder={(rows, from, to) => {
            const changes = reorderGroup(rows, from, to)
            if (changes.length) write(reorderPlaces(trip.id, uid, changes), '無法調整地點順序，請稍後重試。')
          }} />}</>}
      </>)}
      </>}
    </TripPanel>
    <div className="trip-map"><Suspense fallback={<p>正在開啟地圖…</p>}><MapView onReady={setMap} itinerary /></Suspense>
      {map && days && places && <Suspense fallback={null}>
        <TripMarkers map={map} groups={groups} filter={selected?.id ? 'day:' + selected.id : kind}
          focus={focus} selected={placeId} picking={mode === 'add' || mode === 'relocate' || !!sketchLeg} select={item => guardExit(() => { dayControls.reset(); selectPlace(item) })}
          panel={panel} panelHeight={panelHeight} />
        <TripRoutes map={map} routes={mapRoutes} groups={groups} disabled={editing || !!startId} select={id => {
          const leg = routes.connections.find(item => item.id === id)
          if (leg && routes.openId !== id) openConnection(leg)
        }} />
      </Suspense>}
    </div>
    {days && places && !editing && kind !== 'day' && <ActionButton variant="icon" className="trip-route-toggle"
      aria-label="所有路線" title="所有路線" aria-pressed={showAllRoutes} onClick={() => setShowAllRoutes(value => !value)}><Icon name="routes" /></ActionButton>}
    <TripStatus uid={uid} online={online} queued={pendingChanges} offlineMaps={offlineMaps} showDiagnostics={!tool && !mapsOpen && !prepareOpen} />
  </main></FormDismissContext.Provider>
}
