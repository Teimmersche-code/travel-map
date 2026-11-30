import { Suspense, useState, type ComponentType } from 'react'
import { DayControls, DayTabs, useDays, type DayFilter } from '../days/Days'
import { useOnline } from './online'
import type { TripEntry } from './data'

export function TripWorkspace({ trip, uid, MapView }: { trip: TripEntry, uid: string, MapView: ComponentType }) {
  const { days, error } = useDays(trip.id)
  const [filter, setFilter] = useState<DayFilter>({ kind: 'all' })
  const online = useOnline()
  const selected = filter.kind === 'day' ? days?.find(day => day.id === filter.id) : undefined
  return <main className="trip-workspace">
    <aside className="trip-panel" aria-label="行程安排">
      <header><a href="/">我的行程</a><h1>{trip.name}</h1><a href={'/trips/' + trip.id + '/settings'}>行程設定</a></header>
      {error && <p role="alert">{error}</p>}
      {days && <>
        <DayTabs days={days} filter={selected || filter.kind !== 'day' ? filter : { kind: 'all' }} choose={setFilter} />
        <DayControls key={selected?.id ?? 'all'} trip={trip} uid={uid} days={days} selected={selected} online={online} choose={setFilter} />
      </>}
    </aside>
    <div className="trip-map"><Suspense fallback={<p>正在開啟地圖…</p>}><MapView /></Suspense></div>
  </main>
}
