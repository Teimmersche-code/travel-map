import { setListVisible } from '../app-update'
import { offlineHint, useNetworkMessage, useOnline } from './online'
import type { User } from 'firebase/auth'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AccountActions } from '../Account'
import { loadManifest, savedManifest } from '../offline/catalog'
import { readPreparation } from '../offline/preparation-record'
import { listStored, watchArchives } from '../offline/storage'
import { offlineTripReminder } from '../offline/trip-reminder'
import type { Region } from '../model'
import { canCreate, createTrip, type TripEntry } from './data'
import { Avatar } from './ProfileEditor'
import { myProfile, sortMemberTrips, useMemberTrips, usePersonalProfile } from './member-profile'
import { InviteEntry } from './Join'
import { TripForm } from './TripForm'
import { TripImport } from './TripImport'
import { countryName } from './countries'
import { ActionButton, Icon, MoreMenu, TopBar, WarningLine } from '../ui/controls'
import { useScreenSignal } from './ui'
import { navigate } from '../navigation'
import { dateInputValue, formatDate } from '../ui/date-label'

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
function offlineMapStatus(trip: TripEntry, installed: Map<string, Region> | null | undefined) {
  if (!trip.offlineRegions.length) return '未設定'
  if (installed === undefined) return '\u00a0'
  if (installed === null) return '無法讀取'
  const downloaded = trip.offlineRegions.filter(region => installed.has(region.file)).length
  return `${downloaded}/${trip.offlineRegions.length}`
}
function TripCards({ rows, installed, today, uid, host }: {
  rows: TripEntry[]; installed: Map<string, Region> | null | undefined; today: string; uid: string; host?: Region[];
}) {
  return <ul className="trip-list ticket-list">{rows.map(trip => {
    const inProgress = trip.status === 'active' && trip.startDate && trip.startDate <= today && today <= (trip.endDate ?? trip.startDate)
    const day = inProgress && Math.round((Date.parse(today) - Date.parse(trip.startDate!)) / 86400000) + 1
    const startYear = trip.startDate?.slice(0, 4)
    const endYear = trip.endDate?.slice(0, 4)
    const reminder = offlineTripReminder(trip, today, trip.ownerUid === uid, readPreparation(uid, trip.id), installed, host)
    return <li key={trip.id}><a className={inProgress ? 'in-progress' : trip.status === 'archived' ? 'is-archived' : undefined} href={'/trips/' + trip.id}>
      <div className="ticket-top">
        <div className="ticket-meta">
          {!!trip.countries.length && <TicketCountries codes={trip.countries} />}
          <span className="ticket-brand">GUIDEMAP</span>
        </div>
        <strong>{trip.name}</strong>
        {(day || trip.status === 'archived') && <span className="ticket-status">{day ? `進行中 · 第 ${day} 天` : '已封存'}</span>}
        {reminder && <span className="ticket-offline-reminder">{reminder}</span>}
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
let listPosition: { uid: string; top: number; archived: boolean } | undefined

function MembersTrips({ user, restoreError }: { user: User; restoreError?: string }) {
  const { rows, error } = useMemberTrips(user.uid)
  const [installed, setInstalled] = useState<Map<string, Region> | null>()
  const [host, setHost] = useState(() => savedManifest()?.regions)
  const online = useOnline()
  const [notice, setNotice] = useNetworkMessage()
  const signal = useScreenSignal()
  const [creating, setCreating] = useState(false)
  const scroll = useRef<HTMLDivElement>(null)
  const ready = !!rows
  useLayoutEffect(() => {
    if (!ready || creating) return
    setListVisible(true)
    return () => setListVisible(false)
  }, [ready, creating])
  const restoring = useRef(false)
  useLayoutEffect(() => {
    const list = scroll.current
    if (!list || !ready) return
    const details = list.querySelector<HTMLDetailsElement>('details.archived-trips')
    if (listPosition?.uid === user.uid) {
      restoring.current = true
      if (details) details.open = listPosition.archived
      list.scrollTop = listPosition.top
      restoring.current = list.scrollTop < listPosition.top
    }
  }, [ready, user.uid, creating, rows?.length])
  useEffect(() => {
    let current = true
    let revision = 0
    const refresh = () => {
      const id = ++revision
      void listStored().then(items => {
        if (current && id === revision) setInstalled(new Map(items.map(({ region }) => [region.file, region])))
      }, () => { if (current && id === revision) setInstalled(null) })
    }
    refresh()
    const stop = watchArchives(refresh)
    return () => { current = false; stop() }
  }, [])
  useEffect(() => {
    if (!navigator.onLine) return
    const controller = new AbortController()
    void loadManifest(controller.signal).then(manifest => {
      if (!controller.signal.aborted && manifest.fetchedAt !== null) setHost(manifest.regions)
    }).catch(() => {})
    return () => controller.abort()
  }, [])
  const today = dateInputValue(new Date())
  const sorted = rows && sortMemberTrips(rows, today)
  const personal = usePersonalProfile(user.uid)
  const profile = myProfile(user, rows, personal?.data)
  const active = sorted?.filter(trip => trip.status === 'active') ?? []
  const archived = sorted?.filter(trip => trip.status === 'archived') ?? []
  if (creating) return <TripForm restoreError={restoreError} cancel={() => setCreating(false)} save={async details => {
    const ref = await createTrip(user, details, profile)
    if (!signal.aborted) navigate('/trips/' + ref.id)
  }} />
  const canAdd = canCreate(user)
  const list = (invite: () => void, pick?: () => void, importing?: boolean, feedback?: ReactNode) => <div className="trip-list-page">
    <div ref={scroll} className="trip-list-scroll" onScroll={event => {
      const list = event.currentTarget
      if (restoring.current && list.scrollTop === 0) return
      restoring.current = false
      listPosition = { uid: user.uid, top: list.scrollTop, archived: !!list.querySelector('details[open].archived-trips') }
    }}>
    <TopBar className="page-topbar list-topbar" title={
      <MoreMenu title={<h1>我的行程<Icon name="chevronDown" /></h1>}>
        {pick && <button className={!online ? 'needs-network' : ''} aria-disabled={!online} disabled={importing}
          onClick={pick}>匯入行程{!online && <small>需要網路</small>}</button>}
        <button className={!online ? 'needs-network' : ''} aria-disabled={!online}
          onClick={invite}>我有邀請碼{!online && <small>需要網路</small>}</button>
      </MoreMenu>} actions={
      <a className="ui-button ui-icon-button" href="/settings" aria-label="帳號設定" title={profile.name}><Avatar avatar={profile.avatar} /></a>} />
    {restoreError && <WarningLine>{restoreError}</WarningLine>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="status">正在重新連線…</p>}
    {!sorted ? <p role="status">正在讀取行程…</p>
      : active.length ? <TripCards rows={active} installed={installed} today={today} uid={user.uid} host={host} />
      : archived.length ? <p>目前沒有未封存的行程。</p>
      : canAdd ? <p>建立行程後，就能安排每天要去的地點與路線。</p>
      : <div className="empty-trip-list">
        <p>請擁有者傳邀請連結給你</p>
        <ActionButton className={!online ? 'needs-network' : ''} aria-disabled={!online} onClick={invite}>
          我有邀請碼{!online && <small>需要網路</small>}
        </ActionButton>
      </div>}
    {archived.length > 0 && <details className="archived-trips"><summary>已封存（{archived.length}）</summary>
      <TripCards rows={archived} installed={installed} today={today} uid={user.uid} host={host} />
    </details>}
    </div>
    {feedback}
    {canAdd && <footer className="trip-list-footer">
      <ActionButton variant="primary" className={!online ? 'needs-network' : ''} aria-disabled={!online}
        onClick={() => online ? setCreating(true) : setNotice(offlineHint)}>新增行程{!online && <small>需要網路</small>}</ActionButton>
    </footer>}
  </div>
  return <InviteEntry trigger={invite => canAdd
    ? <TripImport user={user} online={online} profile={profile}>{(pick, importing, feedback) => list(invite, pick, importing, feedback)}</TripImport>
    : list(invite)} />
}
export function TripList({ user, restoreError }: { user: User | null; restoreError?: string }) {
  return user ? <MembersTrips key={user.uid} user={user} restoreError={restoreError} /> : <div className="login-page">
    <h1>GuideMap</h1><AccountActions user={null} restoreError={restoreError}><InviteEntry /></AccountActions>
  </div>
}
