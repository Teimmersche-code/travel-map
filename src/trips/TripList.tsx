import { useOnline } from './online'
import { diagnosticsEnabled, onReadError } from '../firebase/diagnostics'
import type { User } from 'firebase/auth'
import { onSnapshot, query, where } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { AccountActions } from '../Account'
import { canCreate, createTrip, trips, type TripEntry } from './data'
import { InviteEntry } from './Join'
import { TripForm } from './TripForm'

export function dateRange(trip: TripEntry) {
  if (trip.startDate && trip.endDate && trip.startDate !== trip.endDate) return trip.startDate + ' 至 ' + trip.endDate
  return trip.startDate ?? (trip.endDate ? '結束於 ' + trip.endDate : '日期未定')
}
function tripGroup(trip: TripEntry, today: string) {
  if (!trip.startDate) return 2
  return (trip.endDate ?? trip.startDate) < today ? 1 : 0
}
function MembersTrips({ user }: { user: User }) {
  const [rows, setRows] = useState<TripEntry[]>()
  const [error, setError] = useState(false)
  const online = useOnline()
  const [notice, setNotice] = useState('')
  const [creating, setCreating] = useState(false)
  useEffect(() => onSnapshot(query(trips, where('memberUids', 'array-contains', user.uid)), { includeMetadataChanges: true }, snapshot => {
    if (snapshot.metadata.fromCache && navigator.onLine) return
    setRows(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as TripEntry)).filter(row => row.status === 'active'))
  }, onReadError(trips.path, () => { setRows([]); setError(true) })), [user.uid])
  const today = new Intl.DateTimeFormat('sv-SE').format(new Date())
  const sorted = rows?.slice().sort((a, b) => tripGroup(a, today) - tripGroup(b, today)
    || (a.startDate ?? '').localeCompare(b.startDate ?? '') || a.name.localeCompare(b.name, 'zh-Hant'))
  if (creating) return <><h1>新增行程</h1><TripForm cancel={() => setCreating(false)} save={async details => {
    const ref = await createTrip(user, details)
    location.assign('/trips/' + ref.id + '/settings')
  }} /></>
  return <><h1>我的行程</h1>
    {notice && <p role="status">{notice}</p>}
    {error ? <p role="alert">無法讀取行程，請重新開啟頁面。</p> : !sorted ? <p role="status">正在讀取行程…</p>
      : sorted.length ? <ul className="trip-list">{sorted.map(trip => <li key={trip.id}>
        <a href={'/trips/' + trip.id + (diagnosticsEnabled ? '?diag=1' : '')}><strong>{trip.name}</strong><span>{dateRange(trip)}</span></a>
      </li>)}</ul> : <p>目前沒有已加入的行程。</p>}
    <div className="bottom-actions">{canCreate(user) && <button className={online ? "primary" : "needs-network"} onClick={() => online ? setCreating(true) : setNotice("此功能需要網路")}>新增行程</button>}
      <InviteEntry /></div>
  </>
}
export function TripList({ user }: { user: User | null }) {
  return user ? <MembersTrips key={user.uid} user={user} /> : <>
    <h1>我的行程</h1><div className="bottom-actions"><AccountActions user={null} /><InviteEntry /></div>
  </>
}
