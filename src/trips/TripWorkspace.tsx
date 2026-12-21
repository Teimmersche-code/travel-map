import { listStored, readBlob, watchArchives } from '../offline/storage'
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType } from 'react'
import { FormDismissContext, type FormExit } from '../ui/form-dismiss'
import { formatDateRange } from '../ui/date-label'
import { flushSync } from 'react-dom'
import type { Map } from 'maplibre-gl'
import { DayOverview, DayTabs, DeleteDaySheet, useDays, type DayFilter } from '../days/Days'
import { DayEditor } from '../days/DayEditor'
import { saveDay } from '../days/data'
import type { DayEntry } from '../days/schedule'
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
import { ActionButton, BottomSheet, CardAction, FinePrint, GroupCard, Icon, TopBar, WarningLine } from '../ui/controls'
import { isDatabaseClosingError, leavePage } from '../navigation'
import { readEditMode, saveEditMode } from './edit-mode'
import { TripPanel, type PanelHeight } from './TripPanel'
import { TripStatus } from './TripStatus'
import { dismissTip, readSeenTips, tipText } from './tips'
import { ServerWait, useAction } from './ui'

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

function EditingDate({ date }: { date: string }) {
  const text = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const value = text.current!
    const available = value.parentElement!
    // Preserve the two-line header and full-sized tap targets, even for two double-digit dates.
    const fit = () => {
      const ratio = Math.min(1, available.clientWidth / value.offsetWidth)
      value.style.transform = ratio < 1 ? `scaleX(${ratio})` : ''
    }
    fit()
    const resize = new ResizeObserver(fit)
    resize.observe(available)
    resize.observe(value)
    return () => resize.disconnect()
  }, [date])
  return <span className="trip-date"><span ref={text}>{date}</span></span>
}

export function TripWorkspace({ trip, uid, MapView, notice, restoreError }: {
  trip: TripEntry, uid: string, MapView: ComponentType<{ onReady?: (map: Map) => void, itinerary?: boolean }>,
  notice?: string, restoreError?: string,
}) {
  const { days, error, pending: pendingDays } = useDays(trip.id)
  const [filter, setFilter] = useState<DayFilter>({ kind: 'all' })
  const [rememberedDay, setRememberedDay] = useState<string>()
  const [overview, setOverview] = useState(false)
  const [dayEditor, setDayEditor] = useState<{ day?: DayEntry }>()
  const [dayConflict, setDayConflict] = useState<string>()
  const [dayToDelete, setDayToDelete] = useState<string>()
  const dayCreate = useAction()
  const relocation = useAction()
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
  const activeFilter = selected || filter.kind !== 'day' && days?.length ? filter : { kind: 'all' } as const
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
    })
  }
  function closeEditor() { setMode(undefined); setLocation(undefined); setPickerStage('search') }
  function saveRelocation(place: PlaceEntry, point: LocationResult) {
    if (!navigator.onLine) { setMessage(offlineHint); return }
    if (relocation.busy) return
    void relocation.run(async () => {
      await updatePlace(trip.id, place.id, uid, { lat: point.lat, lng: point.lng })
      setRelocatedPlaceId(place.id)
    }, '無法儲存地點，請確認行程權限後重試。', 'submit')
    setFocus({ place: point })
    closeEditor()
  }
  function changeFilter(next: DayFilter) {
    if (next.kind === 'day') setRememberedDay(next.id)
    setFilter(next)
  }
  function chooseDay(next: DayFilter) {
    if (!startId) openRoute(undefined)
    changeFilter(next)
    setPlaceId(undefined)
    setFocus(undefined)
  }
  function newDay() {
    if (!online || dayCreate.busy) return
    // Safari's software keyboard needs focus within the tap that opened the form.
    flushSync(() => setDayEditor({}))
  }
  function write(operation: Promise<void>, failure = '無法儲存地點，請確認行程權限後重試。') {
    setMessage('')
    void operation.catch(error => { if (!isDatabaseClosingError(error)) setMessage(failure) })
  }
  function networkAction(operation: () => void) {
    setMessage(online ? '' : offlineHint)
    if (online) operation()
  }
  function addLocation() {
    pickerComponent.current = loadedPicker ?? LazyLocationPicker
    const open = () => {
      if (!canEdit) toggleEdit()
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
    changeFilter(id ? { kind: 'day', id } : { kind: 'candidates' })
  }
  async function saveNew(fields: PlaceFields) {
    if (!navigator.onLine) throw new Error(offlineHint)
    const id = await addPlace(trip.id, uid, { ...fields, order: nextPlaceOrder(places ?? [], fields.dayId) })
    if (fields.category === 'lodging') setFilter({ kind: fields.checkInDate ? 'all' : 'candidates' })
    else changeFilter(fields.dayId ? { kind: 'day', id: fields.dayId } : { kind: 'candidates' })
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
  const layer = editing ? 'editor' : startId ? 'destination'
    : routes.results ? 'results' : leg ? 'connection' : place ? 'place' : 'list'
  const shownPlaceId = layer === 'place' ? place?.id : undefined
  useEffect(() => {
    if (relocatedPlaceId && relocatedPlaceId !== shownPlaceId) setRelocatedPlaceId(undefined)
  }, [relocatedPlaceId, shownPlaceId])
  const tool = sketchLeg ? 'sketch' : mode === 'edit' || mode === 'add' && location ? 'form' : mode ? pickerStage : undefined
  const listView = layer === 'list'
  const emptyPlaces = days && places && !groups.some(group => group.rows.length)
  const emptyTitle = kind === 'candidates' ? '候選是空的' : kind === 'day' ? '這天還沒有地點' : '這個行程還沒有地點'
  const addPlaceButton = <ActionButton variant="primary" className={!online ? 'needs-network' : ''} aria-disabled={!online}
    onClick={() => networkAction(() => guardExit(addLocation))}>新增地點{!online && <small>需要網路</small>}</ActionButton>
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
      closeEditor()
      setSketch(undefined)
      if (startId) closeConnection()
    }
  }
  const tripSettings = '/trips/' + trip.id + '/settings'
  const date = formatDateRange(trip.startDate, trip.endDate, !canEdit)
  const tripTitle = <>
    <span className="trip-title-line"><span title={trip.name}>{trip.name}</span>
      {!canEdit && <span className="trip-title-chevron" aria-hidden="true">›</span>}</span>
    <span className="trip-subtitle">
      {!editable && <span>已封存 · </span>}
      {canEdit && <strong>編輯中</strong>}
      {canEdit ? <EditingDate date={date} /> : <span className="trip-date">{date}</span>}
    </span>
  </>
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
      guardExit(() => { void leavePage(link.href) })
    }}><TopBar className={'trip-header' + (canEdit ? ' is-editing' : '')}
      leading={<a className="ui-button ui-icon-button" href="/" aria-label="返回我的行程"><Icon name="back" /></a>}
      title={<h1>{canEdit ? tripTitle :
        <a className="trip-title-link" href={tripSettings} aria-label={`行程設定 · ${trip.name}`}>{tripTitle}</a>}</h1>}
      actions={editable && <ActionButton variant="icon" aria-label={canEdit ? '完成' : '編輯行程內容'}
        onClick={() => guardExit(toggleEdit)}><Icon name={canEdit ? 'check' : 'pencil'} /></ActionButton>} />
      {restoreError && <WarningLine>{restoreError}</WarningLine>}
    </div>
    <TripPanel panel={panel} height={panelHeight} change={setPanelHeight} layer={layer} fixed={!!tool}
      top={listView && days ? <DayTabs days={days} filter={activeFilter} choose={next => guardExit(() => chooseDay(next))}
        remembered={rememberedDay} overview={() => setOverview(true)} conflict={day => setDayConflict(day.id)} /> : subpanel &&
        <TopBar className="trip-panel-bar" leading={<ActionButton variant="icon" aria-label={subpanel.back} onClick={subpanel.close}>
          <Icon name="back" /></ActionButton>} title={<h2>{subpanel.title}</h2>} />}
      footer={hasRouteSources ? <RouteSources /> : listView && canEdit && days && places && addPlaceButton}>
      {notice && <p role="status">{notice}</p>}
      {[error, placeError, routes.error].filter(Boolean).map(text => <p role="alert" key={text}>{text}</p>)}
      {message && <p role="status">{message}</p>}
      <ServerWait action={dayCreate} />
      <ServerWait action={relocation} />
      {[dayCreate.error, relocation.error].filter(Boolean).map(text => <WarningLine key={text}>{text}</WarningLine>)}
      {shownPlaceId && shownPlaceId === relocatedPlaceId && <p role="status">已更新位置</p>}
      {routes.message && <p role="status">{routes.message}</p>}
      {listView && tipCard}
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
        {mode === 'edit' && place ? <PlaceForm key={place.id} days={days} trip={trip}
          initial={place} save={saveEdit} cancel={closeEditor} editing /> : location && mode === 'add' ? <PlaceForm days={days} trip={trip} initial={{
          name: [location.chinese !== location.name ? location.chinese : '', location.name].filter(Boolean).join(' ').slice(0, 200),
          lat: location.lat, lng: location.lng, category: 'sight', dayId: selected?.id ?? null,
          order: 0, plannedTime: null, stayMinutes: null, hours: '', price: '', note: '',
          links: [], checkInDate: null, checkOutDate: null,
        }} machineTranslated={location.machineTranslated} save={saveNew} cancel={closeEditor} /> : mode !== 'add' && !place ?
          <button onClick={closeEditor}>返回地點清單</button> : <Suspense fallback={<p>正在開啟地點搜尋…</p>}>
          <LocationPicker map={map} online={online} countries={trip.countries} stageChanged={setPickerStage} relocate={mode === 'relocate' ? place : undefined} confirm={point => {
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
          edit={() => setMode('edit')} relocateDisabled={relocation.busy}
          relocate={() => networkAction(() => { setPickerStage('adjust'); setMode('relocate') })}
          depart={() => routes.begin(place)} departDisabled={!routes.ready || routes.busy} close={closePlace}
          remove={() => deletePlaceWithRoutes(trip.id, place.id)}>
          {trip.photosPurged ? <section><h3>照片</h3><p>照片已移出，可從 zip 還原</p></section>
            : <PlacePhotos tripId={trip.id} placeId={place.id} place={place.name} editable={canEdit} online={online}
              owner={uid === trip.ownerUid} pendingChanged={setCachedPendingPhotos} />}
          <PlaceTransport place={place} days={days} routes={routes} open={openConnection} />
        </PlaceDetails>}
        {(listView || startId) && <>
          {listView && days.length === 0 && canEdit && <ActionButton className="day-first-add" disabled={!online || dayCreate.busy}
            onClick={newDay}>＋ 新增第一天{!online && <small>需要網路</small>}</ActionButton>}
          {listView && days.length === 0 && !emptyPlaces && <h2 className="day-candidate-count">
            候選 · {groups.find(group => group.kind === 'candidates')?.rows.length ?? 0} 個地點
          </h2>}
          {listView && emptyPlaces ? <div className="trip-empty-guide">
            <p>{emptyTitle}</p>
            {editable && (kind === 'all' ? <>
              <FinePrint>可以搜尋名稱、地址，或貼上 Google Maps 網址</FinePrint>
              {canEdit && <FinePrint>地點可以先放候選，之後再排進某一天</FinePrint>}
              {!canEdit && addPlaceButton}
            </> : kind === 'candidates' ? <FinePrint>還沒排進某一天的地點會放在這裡</FinePrint> :
              canEdit && <FinePrint>新增的地點會放進這天</FinePrint>)}
          </div> : <PlaceList groups={groups} editable={canEdit && !startId}
          grouped={kind !== 'day' && !startId && days.length > 0} select={item => guardExit(() => selectPlace(item))}
          emptyMessage={kind === 'day' ? '這天還沒有地點' : '這裡還沒有地點。'}
          reorder={(rows, from, to) => {
            const changes = reorderGroup(rows, from, to)
            if (changes.length) write(reorderPlaces(trip.id, uid, changes), '無法調整地點順序，請稍後重試。')
          }} />}</>}
      </>)}
    </TripPanel>
    <div className="trip-map"><Suspense fallback={<p>正在開啟地圖…</p>}><MapView onReady={setMap} itinerary /></Suspense>
      {map && days && places && <Suspense fallback={null}>
        <TripMarkers map={map} groups={groups} places={places} filter={selected?.id ? 'day:' + selected.id : kind}
          focus={focus} selected={placeId} picking={mode === 'add' || mode === 'relocate' || !!sketchLeg} select={item => guardExit(() => selectPlace(item))}
          panel={panel} panelHeight={panelHeight} />
        <TripRoutes map={map} routes={mapRoutes} groups={groups} disabled={editing || !!startId} select={id => {
          const leg = routes.connections.find(item => item.id === id)
          if (leg && routes.openId !== id) openConnection(leg)
        }} />
      </Suspense>}
    </div>
    {days && places && !editing && kind !== 'day' && <ActionButton variant="icon" className="trip-route-toggle"
      aria-label="所有路線" title="所有路線" aria-pressed={showAllRoutes} onClick={() => setShowAllRoutes(value => !value)}><Icon name="routes" /></ActionButton>}
    <TripStatus uid={uid} online={online} queued={pendingChanges} offlineMaps={offlineMaps} showDiagnostics={!tool} />
    {overview && days && places && <DayOverview days={days} places={places} selected={selected?.id} editing={canEdit} online={online} creating={dayCreate.busy}
      addFeedback={<ServerWait action={dayCreate} />}
      close={() => setOverview(false)} choose={day => { setOverview(false); chooseDay({ kind: 'day', id: day.id }) }}
      add={newDay} edit={day => setDayEditor({ day })} remove={day => setDayToDelete(day.id)}
      conflict={day => setDayConflict(day.id)} />}
    {dayConflict && <BottomSheet title="日期重複" close={() => setDayConflict(undefined)}>
      <WarningLine>兩天排到同一天，請把其中一天改日期或改為未定</WarningLine>
      {editable && <ActionButton variant="primary" disabled={!days?.some(day => day.id === dayConflict)} onClick={() => {
        if (!canEdit) toggleEdit()
        setDayEditor({ day: days?.find(day => day.id === dayConflict) })
        setDayConflict(undefined)
      }}>編輯這天</ActionButton>}
    </BottomSheet>}
    {dayEditor && days &&
      <DayEditor trip={trip} days={days} online={online} openedDay={dayEditor.day} day={days.find(day => day.id === dayEditor.day?.id)}
        close={() => setDayEditor(undefined)} save={(value, existing, displaced) => {
          setDayEditor(undefined)
          setMessage('')
          if (existing) {
            write(saveDay(trip.id, value, existing, displaced).saved, '無法儲存這天，請重試。')
          } else {
            void dayCreate.run(async () => {
              const { id, saved } = saveDay(trip.id, value, undefined, displaced)
              setOverview(false)
              chooseDay({ kind: 'day', id })
              setPanelHeight(height => height === 'collapsed' ? 'half' : height)
              await saved
            }, '無法儲存這天，請重試。', 'submit')
          }
        }} />}
    {days?.filter(day => day.id === dayToDelete).map(day => <DeleteDaySheet key={day.id} tripId={trip.id} uid={uid}
      day={day} online={online} close={() => setDayToDelete(undefined)} deleted={() => {
        setDayToDelete(undefined)
        if (filter.kind === 'day' && filter.id === day.id) chooseDay({ kind: 'all' })
        if (days.length === 1) setOverview(false)
      }} />)}
  </main></FormDismissContext.Provider>
}
