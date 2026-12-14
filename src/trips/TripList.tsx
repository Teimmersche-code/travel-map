import { offlineHint, useNetworkMessage, useOnline } from './online'
import { watchQuery } from '../firebase/subscriptions'
import type { User } from 'firebase/auth'
import { query, where } from 'firebase/firestore'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AccountActions, Avatar } from '../Account'
import { listStored, watchArchives, type StoredRegion } from '../offline/storage'
import { canCreate, createTrip, readTrip, trips, type TripEntry } from './data'
import { InviteEntry } from './Join'
import { TripForm } from './TripForm'
import { TripImport } from './TripImport'
import { countryName } from './countries'
import { ActionButton, MoreMenu, TopBar, WarningLine } from '../ui/controls'
import { formatDate } from '../ui/date-label'

function CountriesLine({ names, count }: { names: string[]; count: number }) {
  return <>{names.slice(0, count).map((name, index) => <span key={name}>
    {index > 0 && <span className="ticket-country-dot" aria-hidden="true"> · </span>}{name}
  </span>)}{count < names.length && <>{count > 0 ? ' ' : ''}等 {names.length} 國</>}</>
}

function TicketCountries({ codes }: { codes: string[] }) {
  const names = codes.map(code => countryName(code))
  const shown = useRef<HTMLSpanElement>(null)
  const measurements = useRef<HTMLSpanElement>(null)
  const [count, setCount] = useState(names.length)
  useLayoutEffect(() => {
    const line = shown.current!
    const samples = Array.from(measurements.current!.children)
    const fit = () => {
      let size = samples.length - 1
      while (size > 0 && samples[size].getBoundingClientRect().width > line.clientWidth) size--
      setCount(size)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(line)
    samples.forEach(sample => observer.observe(sample))
    return () => observer.disconnect()
  }, [codes])
  return <span className="ticket-countries" ref={shown} title={names.join('、')}>
    <CountriesLine names={names} count={count} />
    <span className="ticket-country-measure" ref={measurements} aria-hidden="true">
      {Array.from({ length: names.length + 1 }, (_, size) => <span key={size}><CountriesLine names={names} count={size} /></span>)}
    </span>
  </span>
}
function tripGroup(trip: TripEntry, today: string) {
  const end = trip.endDate ?? trip.startDate
  return !end ? 2 : end < today ? 1 : 0
}
function offlineMapStatus(trip: TripEntry, installed: Map<string, StoredRegion> | undefined) {
  if (!trip.offlineRegions.length) return '未設定'
  if (!installed) return '無法讀取'
  const downloaded = trip.offlineRegions.filter(region => installed.has(region.file)).length
  return `${downloaded}/${trip.offlineRegions.length}`
}
function TripCards({ rows, installed, today }: { rows: TripEntry[]; installed: Map<string, StoredRegion> | undefined; today: string }) {
  return <ul className="trip-list ticket-list">{rows.map(trip => {
    const inProgress = trip.status === 'active' && trip.startDate && trip.startDate <= today && today <= (trip.endDate ?? trip.startDate)
    const day = inProgress && Math.round((Date.parse(today) - Date.parse(trip.startDate!)) / 86400000) + 1
    const startYear = trip.startDate?.slice(0, 4)
    const endYear = trip.endDate?.slice(0, 4)
    return <li key={trip.id}><a className={inProgress ? 'in-progress' : trip.status === 'archived' ? 'is-archived' : undefined} href={'/trips/' + trip.id}>
      <div className="ticket-top">
        <div className="ticket-meta">
          {!!trip.countries.length && <TicketCountries codes={trip.countries} />}
          <span className="ticket-brand">GUIDEMAP</span>
        </div>
        <strong>{trip.name}</strong>
        {(day || trip.status === 'archived') && <span className="ticket-status">{day ? `進行中 · 第 ${day} 天` : '已封存'}</span>}
      </div>
      <dl className="ticket-details">
        {startYear || endYear ? <>
          <div><dt>出發{startYear && ` · ${startYear}`}</dt><dd>{trip.startDate ? <time dateTime={trip.startDate}>{formatDate(trip.startDate)}</time> : '未定'}</dd></div>
          <div><dt>回程{endYear && endYear !== startYear && ` · ${endYear}`}</dt><dd>{trip.endDate ? <time dateTime={trip.endDate}>{formatDate(trip.endDate)}</time> : '未定'}</dd></div>
        </> : <div className="ticket-undated"><dt>出發 / 回程</dt><dd>日期未定</dd></div>}
        <div><dt>人數</dt><dd>{trip.memberUids.length}</dd></div>
        <div><dt>離線地圖</dt><dd>{offlineMapStatus(trip, installed)}</dd></div>
      </dl>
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
  const footer = (invite: () => void, pick?: () => void, importing?: boolean) => <footer className="trip-list-footer">
      {canAdd && <ActionButton variant="primary" className={!online ? 'needs-network' : ''} aria-disabled={!online}
        onClick={() => online ? setCreating(true) : setNotice(offlineHint)}>新增行程{!online && <small>需要網路</small>}</ActionButton>}
      <MoreMenu label="行程列表選單" upwards>
        {pick && <button className={!online ? 'needs-network' : ''} aria-disabled={!online} disabled={importing}
          onClick={pick}>匯入行程{!online && <small>需要網路</small>}</button>}
        <button className={!online ? 'needs-network' : ''} aria-disabled={!online}
          onClick={invite}>我有邀請碼{!online && <small>需要網路</small>}</button>
      </MoreMenu></footer>
  return <InviteEntry trigger={invite => <div className="trip-list-page">
    <div className="trip-list-scroll">
    <TopBar className="page-topbar list-topbar" title={<h1>我的行程</h1>} actions={
      <a className="ui-button ui-icon-button" href="/settings" aria-label="帳號設定"><Avatar user={user} name={rows?.[0]?.memberNames[user.uid]} /></a>} />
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
    {archived.length > 0 && <details className="archived-trips"><summary>已封存（{archived.length}）</summary>
      <TripCards rows={archived} installed={installed} today={today} />
    </details>}
    </div>
    {canAdd ? <TripImport user={user} online={online}>{(pick, importing) => footer(invite, pick, importing)}</TripImport> : footer(invite)}
  </div>} />
}
export function TripList({ user, restoreError }: { user: User | null; restoreError?: string }) {
  return user ? <MembersTrips key={user.uid} user={user} restoreError={restoreError} /> : <div className="login-page">
    <h1>GuideMap</h1><AccountActions user={null} restoreError={restoreError}><InviteEntry /></AccountActions>
  </div>
}
