import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import type { Map } from 'maplibre-gl'
import { DayControls, DayTabs, useDays, type DayFilter } from '../days/Days'
import { useOnline } from './online'
import type { TripEntry } from './data'
import { addPlace, deletePlace, reorderPlaces, updatePlace, watchPlaces, type PlaceEntry, type PlaceFields } from '../places/data'
import { PlaceForm } from '../places/PlaceForm'
import { PlaceDetails, PlaceList } from '../places/PlaceList'
import { nextPlaceOrder, placeGroups, reorderGroup } from '../places/itinerary'
import { offlineHint, type LocationResult } from '../places/search'
import type { MapFocus } from '../map/TripMarkers'

const LocationPicker = lazy(() => import('../places/LocationPicker').then(module => ({ default: module.LocationPicker })))
const TripMarkers = lazy(() => import('../map/TripMarkers').then(module => ({ default: module.TripMarkers })))

export function TripWorkspace({ trip, uid, MapView }: {
  trip: TripEntry, uid: string, MapView: ComponentType<{ onReady?: (map: Map) => void, itinerary?: boolean }>,
}) {
  const { days, error, pending: pendingDays } = useDays(trip.id)
  const [filter, setFilter] = useState<DayFilter>({ kind: 'all' })
  const [map, setMap] = useState<Map>()
  const [mode, setMode] = useState<'add' | 'edit' | 'relocate'>()
  const [location, setLocation] = useState<LocationResult>()
  const [message, setMessage] = useState('')
  const [places, setPlaces] = useState<PlaceEntry[]>()
  const [pending, setPending] = useState(0)
  const [placeError, setPlaceError] = useState('')
  const [placeId, setPlaceId] = useState<string>()
  const [focus, setFocus] = useState<MapFocus>()
  const [expanded, setExpanded] = useState(true)
  const panel = useRef<HTMLElement>(null)
  const online = useOnline()
  const editable = trip.status === 'active'
  const selected = filter.kind === 'day' ? days?.find(day => day.id === filter.id) : undefined
  const activeFilter = selected || filter.kind !== 'day' ? filter : { kind: 'all' } as const
  const kind = activeFilter.kind
  const groups = useMemo(() => placeGroups(places ?? [], days ?? [], selected ?
    { kind: 'day', id: selected.id } : { kind: kind === 'day' ? 'all' : kind }), [places, days, kind, selected])
  const place = mode === 'edit' || mode === 'relocate' ? places?.find(item => item.id === placeId) :
    groups.flatMap(group => group.rows).find(row => row.place.id === placeId)?.place

  useEffect(() => watchPlaces(trip.id, (items, queued) => { setPlaces(items); setPending(queued) },
    () => setPlaceError('無法讀取地點，請確認網路與行程權限。')), [trip.id])
  const selectMarker = useCallback((item: PlaceEntry) => {
    setExpanded(true)
    setPlaceId(item.id)
    requestAnimationFrame(() => panel.current?.querySelector(`[data-place-id="${CSS.escape(item.id)}"]`)
      ?.scrollIntoView({ block: 'nearest' }))
    setFocus({ place: item })
  }, [])
  function selectRow(item: PlaceEntry) {
    setPlaceId(item.id)
    setFocus({ place: item })
    requestAnimationFrame(() => panel.current?.querySelector('.place-detail')?.scrollIntoView({ block: 'nearest' }))
  }
  function closeEditor() { setMode(undefined); setLocation(undefined) }
  function chooseDay(next: DayFilter) {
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
      <header><a href="/">我的行程</a><h1>{trip.name}</h1><a href={'/trips/' + trip.id + '/settings'}>行程設定</a>
        <button className="panel-toggle" aria-expanded={expanded} aria-controls="trip-panel-content"
          onClick={() => setExpanded(value => !value)}>{expanded ? '收合' : '展開'}</button>
      </header>
      {error && <p role="alert">{error}</p>}
      {placeError && <p role="alert">{placeError}</p>}
      {message && <p role="status">{message}</p>}
      {days && !mode && <DayTabs days={days} filter={activeFilter} choose={chooseDay} />}
      <div id="trip-panel-content">
      {days && places && (mode ? <>
        <h2>{mode === 'edit' ? '編輯地點' : mode === 'relocate' ? '重新定位' : '新增地點'}</h2>
        {mode === 'edit' && place ? <PlaceForm key={place.id} days={days}
          initial={place} save={saveEdit} cancel={closeEditor} editing /> : location && mode === 'add' ? <PlaceForm days={days} initial={{
          name: [location.chinese !== location.name ? location.chinese : '', location.name].filter(Boolean).join(' ').slice(0, 200),
          lat: location.lat, lng: location.lng, category: 'sight', dayId: selected?.id ?? null,
          order: 0, plannedTime: null, stayMinutes: null, hours: '', price: '', note: '',
          links: [], checkInDate: null, checkOutDate: null,
        }} save={saveNew} cancel={closeEditor} /> : mode !== 'add' && !place ?
          <button onClick={closeEditor}>返回地點清單</button> : <Suspense fallback={<p>正在開啟地點搜尋…</p>}>
          <LocationPicker map={map} online={online} confirm={point => {
            if (mode !== 'relocate' || !place) { setLocation(point); return }
            write(updatePlace(trip.id, place.id, uid, { lat: point.lat, lng: point.lng }))
            closeEditor()
          }} cancel={closeEditor} />
        </Suspense>}
      </> : <>
        <DayControls key={selected?.id ?? 'all'} trip={trip} uid={uid} days={days} selected={selected} online={online} choose={chooseDay} />
        {editable && <button className={online ? 'primary add-place' : 'needs-network add-place'}
          onClick={() => networkAction(() => setMode('add'))}>新增地點</button>}
        {place && <PlaceDetails key={place.id} place={place} days={days} editable={editable} online={online} move={move}
          edit={() => setMode('edit')} relocate={() => networkAction(() => setMode('relocate'))} close={() => setPlaceId(undefined)}
          remove={() => networkAction(() => {
            if (window.confirm(`確定刪除「${place.name}」？`)) write(deletePlace(trip.id, place.id), '無法刪除地點，請稍後重試。')
          })} />}
        <PlaceList groups={groups} editable={editable} selected={placeId} select={selectRow}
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
          focus={focus} selected={placeId} picking={mode === 'add' || mode === 'relocate'} select={selectMarker} />
      </Suspense>}
      <span className="trip-network" role="status">{pending + pendingDays ? `有 ${pending + pendingDays} 筆未同步變更` : online ? '線上' : '離線'}</span>
    </div>
  </main>
}
