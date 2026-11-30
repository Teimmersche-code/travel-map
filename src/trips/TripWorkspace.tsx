import { lazy, Suspense, useState, type ComponentType } from 'react'
import type { Map } from 'maplibre-gl'
import { DayControls, DayTabs, useDays, type DayFilter } from '../days/Days'
import { useOnline } from './online'
import type { TripEntry } from './data'
import { addPlace } from '../places/data'
import { PlaceForm } from '../places/PlaceForm'
import { offlineHint, type LocationResult } from '../places/search'

const LocationPicker = lazy(() => import('../places/LocationPicker').then(module => ({ default: module.LocationPicker })))

export function TripWorkspace({ trip, uid, MapView }: {
  trip: TripEntry, uid: string, MapView: ComponentType<{ onReady?: (map: Map) => void }>,
}) {
  const { days, error } = useDays(trip.id)
  const [filter, setFilter] = useState<DayFilter>({ kind: 'all' })
  const [map, setMap] = useState<Map>()
  const [adding, setAdding] = useState(false)
  const [location, setLocation] = useState<LocationResult>()
  const [message, setMessage] = useState('')
  const online = useOnline()
  const selected = filter.kind === 'day' ? days?.find(day => day.id === filter.id) : undefined
  function closePlace() { setAdding(false); setLocation(undefined) }
  return <main className="trip-workspace">
    <aside className="trip-panel" aria-label="行程安排">
      <header><a href="/">我的行程</a><h1>{trip.name}</h1><a href={'/trips/' + trip.id + '/settings'}>行程設定</a></header>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {days && (adding ? <>
        <h2>新增地點</h2>
        {location ? <PlaceForm days={days} initial={{
          name: [location.chinese !== location.name ? location.chinese : '', location.name].filter(Boolean).join(' ').slice(0, 200),
          lat: location.lat, lng: location.lng, category: 'sight', dayId: selected?.id ?? null,
          order: Date.now(), plannedTime: null, stayMinutes: null, hours: '', price: '', note: '',
          links: [], checkInDate: null, checkOutDate: null,
        }} save={async fields => {
          if (!navigator.onLine) throw new Error(offlineHint)
          await addPlace(trip.id, uid, fields)
          closePlace()
        }} cancel={closePlace} /> : <Suspense fallback={<p>正在開啟地點搜尋…</p>}>
          <LocationPicker map={map} online={online} confirm={setLocation} cancel={closePlace} />
        </Suspense>}
      </> : <>
        <DayTabs days={days} filter={selected || filter.kind !== 'day' ? filter : { kind: 'all' }} choose={setFilter} />
        <DayControls key={selected?.id ?? 'all'} trip={trip} uid={uid} days={days} selected={selected} online={online} choose={setFilter} />
        {trip.status === 'active' && <button className={online ? 'primary add-place' : 'needs-network add-place'} onClick={() => {
          if (online) { setMessage(''); setAdding(true) } else setMessage(offlineHint)
        }}>新增地點</button>}
      </>)}
    </aside>
    <div className="trip-map"><Suspense fallback={<p>正在開啟地圖…</p>}><MapView onReady={setMap} /></Suspense></div>
  </main>
}
