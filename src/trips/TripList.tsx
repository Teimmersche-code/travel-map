import { offlineHint, useNetworkMessage, useOnline } from './online'
import { watchQuery } from '../firebase/subscriptions'
import type { User } from 'firebase/auth'
import { query, where } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { AccountActions } from '../Account'
import { hasUpdate } from '../offline/catalog'
import { listStored, watchArchives, type StoredRegion } from '../offline/storage'
import { canCreate, createTrip, trips, type TripEntry } from './data'
import { InviteEntry } from './Join'
import { TripForm } from './TripForm'
import { TripImport } from './TripImport'

export function dateRange(trip: TripEntry) {
  if (trip.startDate && trip.endDate && trip.startDate !== trip.endDate) return trip.startDate + ' 至 ' + trip.endDate
  return trip.startDate ?? (trip.endDate ? '結束於 ' + trip.endDate : '日期未定')
}
function tripGroup(trip: TripEntry, today: string) {
  const end = trip.endDate ?? trip.startDate
  return !end ? 2 : end < today ? 1 : 0
}
function offlineMapStatus(trip: TripEntry, installed: Map<string, StoredRegion> | undefined) {
  if (!trip.offlineRegions.length) return '未設定離線地圖'
  if (!installed) return '離線地圖狀態無法讀取'
  let downloaded = 0
  let stale = 0
  for (const region of trip.offlineRegions) {
    const saved = installed.get(region.file)
    if (!saved) continue
    downloaded++
    if (hasUpdate(region, saved.region)) stale++
  }
  return `離線地圖 ${downloaded}/${trip.offlineRegions.length}` + (stale ? `（需更新 ${stale}）` : '')
}
function TripCards({ rows, installed }: { rows: TripEntry[]; installed: Map<string, StoredRegion> | undefined }) {
  return <ul className="trip-list">{rows.map(trip => <li key={trip.id}>
    <a href={'/trips/' + trip.id}><strong>{trip.name}</strong><span>{dateRange(trip)}</span>
      <span>{offlineMapStatus(trip, installed)}{trip.status === 'archived' && ' · 已封存'}</span></a>
  </li>)}</ul>
}
function MembersTrips({ user }: { user: User }) {
  const [rows, setRows] = useState<TripEntry[]>()
  const [installed, setInstalled] = useState<Map<string, StoredRegion>>()
  const [error, setError] = useState(false)
  const online = useOnline()
  const [notice, setNotice] = useNetworkMessage()
  const [creating, setCreating] = useState(false)
  useEffect(() => watchQuery(query(trips, where('memberUids', 'array-contains', user.uid)), trips.path, snapshot => {
    setRows(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as TripEntry)))
  }, setError), [user.uid])
  useEffect(() => {
    let current = true
    const refresh = () => { void listStored().then(items => {
      if (current) setInstalled(new Map(items.map(item => [item.region.file, item])))
    }, () => { if (current) setInstalled(undefined) }) }
    refresh()
    const stop = watchArchives(refresh)
    return () => { current = false; stop() }
  }, [])
  const today = new Intl.DateTimeFormat('sv-SE').format(new Date())
  const sorted = rows?.slice().sort((a, b) => tripGroup(a, today) - tripGroup(b, today)
    || (a.startDate ?? a.endDate ?? '').localeCompare(b.startDate ?? b.endDate ?? '') || a.name.localeCompare(b.name, 'zh-Hant'))
  const active = sorted?.filter(trip => trip.status === 'active') ?? []
  const archived = sorted?.filter(trip => trip.status === 'archived') ?? []
  if (creating) return <><h1>新增行程</h1><TripForm cancel={() => setCreating(false)} save={async details => {
    const ref = await createTrip(user, details)
    location.assign('/trips/' + ref.id + '/settings')
  }} /></>
  return <><h1>我的行程</h1>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="status">正在重新連線…</p>}
    {!sorted ? <p role="status">正在讀取行程…</p>
      : active.length ? <TripCards rows={active} installed={installed} />
      : <p>{archived.length ? '目前沒有未封存的行程。' : '目前沒有已加入的行程。'}</p>}
    {archived.length > 0 && <details><summary>已封存（{archived.length}）</summary>
      <TripCards rows={archived} installed={installed} />
    </details>}
    <div className="bottom-actions">{canCreate(user) && <button className={online ? "primary" : "needs-network"} onClick={() => online ? setCreating(true) : setNotice(offlineHint)}>新增行程</button>}
      {canCreate(user) && <TripImport user={user} online={online} />}
      <InviteEntry /></div>
  </>
}
export function TripList({ user }: { user: User | null }) {
  return user ? <MembersTrips key={user.uid} user={user} /> : <>
    <h1>我的行程</h1><div className="bottom-actions"><AccountActions user={null} /><InviteEntry /></div>
  </>
}
