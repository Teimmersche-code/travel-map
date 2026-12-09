import { offlineHint, useNetworkMessage, useOnline } from './online'
import { watchQuery } from '../firebase/subscriptions'
import type { User } from 'firebase/auth'
import { query, where } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { AccountActions, Avatar } from '../Account'
import { hasUpdate } from '../offline/catalog'
import { listStored, watchArchives, type StoredRegion } from '../offline/storage'
import { canCreate, createTrip, readTrip, trips, type TripEntry } from './data'
import { InviteEntry } from './Join'
import { TripForm } from './TripForm'
import { TripImport } from './TripImport'
import { countryName } from './countries'
import { ActionButton, MoreMenu, TopBar, WarningLine } from '../ui/controls'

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
function TripCards({ rows, installed, today }: { rows: TripEntry[]; installed: Map<string, StoredRegion> | undefined; today: string }) {
  return <ul className="trip-list ticket-list">{rows.map(trip => {
    const inProgress = trip.status === 'active' && trip.startDate && trip.startDate <= today && today <= (trip.endDate ?? trip.startDate)
    const day = inProgress && Math.round((Date.parse(today) - Date.parse(trip.startDate!)) / 86400000) + 1
    const countries = trip.countries.map(code => countryName(code, 'en').toUpperCase()).join(' · ')
    return <li key={trip.id}><a className={inProgress ? 'in-progress' : undefined} href={'/trips/' + trip.id}>
      <span className="ticket-meta"><span>{countries}</span><span>{trip.memberUids.length} 人</span></span>
      <strong>{trip.name}</strong>
      <span className="ticket-divider" aria-hidden="true" />
      <span className="ticket-details"><span>{dateRange(trip)}</span><span>{offlineMapStatus(trip, installed)}</span></span>
      {(day || trip.status === 'archived') && <span className="ticket-status">{day ? `進行中 · 第 ${day} 天` : '已封存'}</span>}
    </a></li>
  })}</ul>
}
function MembersTrips({ user, restoreError }: { user: User; restoreError?: string }) {
  const [rows, setRows] = useState<TripEntry[]>()
  const [installed, setInstalled] = useState<Map<string, StoredRegion>>()
  const [error, setError] = useState(false)
  const online = useOnline()
  const [notice, setNotice] = useNetworkMessage()
  const [creating, setCreating] = useState(false)
  useEffect(() => watchQuery(query(trips, where('memberUids', 'array-contains', user.uid)), trips.path, snapshot => {
    setRows(snapshot.docs.map(doc => readTrip(doc.id, doc.data())))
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
  if (creating) return <TripForm restoreError={restoreError} cancel={() => setCreating(false)} save={async details => {
    const ref = await createTrip(user, details)
    location.assign('/trips/' + ref.id + '/settings')
  }} />
  const canAdd = canCreate(user)
  const header = (invite: () => void, pick?: () => void, importing?: boolean) => <TopBar className="page-topbar list-topbar"
    title={<h1>我的行程</h1>} actions={<div className="list-actions">
      <a className="ui-button ui-icon-button" href="/settings" aria-label="帳號設定"><Avatar user={user} name={rows?.[0]?.memberNames[user.uid]} /></a>
      <MoreMenu label="行程列表選單">
        {pick && <button className={!online ? 'needs-network' : ''} aria-disabled={!online} disabled={importing}
          onClick={pick}>匯入行程{!online && <small>需要網路</small>}</button>}
        <button className={!online ? 'needs-network' : ''} aria-disabled={!online}
          onClick={invite}>我有邀請碼{!online && <small>需要網路</small>}</button>
      </MoreMenu></div>} />
  return <InviteEntry trigger={invite => <>
    {canAdd ? <TripImport user={user} online={online}>{(pick, importing) => header(invite, pick, importing)}</TripImport> : header(invite)}
    {restoreError && <WarningLine>{restoreError}</WarningLine>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="status">正在重新連線…</p>}
    {!sorted ? <p role="status">正在讀取行程…</p>
      : active.length ? <TripCards rows={active} installed={installed} today={today} />
      : archived.length ? <p>目前沒有未封存的行程。</p>
      : canAdd ? <p>建立行程後，就能安排每天要去的地點與路線。</p>
      : <div className="empty-trip-list">
        <p>請擁有者傳邀請連結給你</p>
        <ActionButton className={!online ? 'needs-network' : ''} aria-disabled={!online} onClick={invite}>
          我有邀請碼{!online && <small>需要網路</small>}
        </ActionButton>
      </div>}
    {canAdd && <ActionButton variant="primary" className={!online ? 'needs-network' : ''} aria-disabled={!online}
      onClick={() => online ? setCreating(true) : setNotice(offlineHint)}>新增行程{!online && <small>需要網路</small>}</ActionButton>}
    {archived.length > 0 && <details className="archived-trips"><summary>已封存（{archived.length}）</summary>
      <TripCards rows={archived} installed={installed} today={today} />
    </details>}
  </>} />
}
export function TripList({ user, restoreError }: { user: User | null; restoreError?: string }) {
  return user ? <MembersTrips key={user.uid} user={user} restoreError={restoreError} /> : <div className="login-page">
    <h1>GuideMap</h1><AccountActions user={null} restoreError={restoreError}><InviteEntry /></AccountActions>
  </div>
}
