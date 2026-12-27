import { lazyScreen } from '../ui/lazy-screen'
import { offlineHint, useOnline } from './online'
import { observeResult } from '../firebase/operations'
import { ensureAppCheck, receivedServerSnapshot } from '../firebase/client'
import { finishMembershipUpgrade } from '../firebase/account'
import { watchQuery, watchSnapshots } from '../firebase/subscriptions'
import type { User } from 'firebase/auth'
import { collection, deleteDoc, doc, getDocsFromServer, onSnapshot, query, where, type DocumentSnapshot, type Timestamp } from 'firebase/firestore'
import { Suspense, useEffect, useRef, useState } from 'react'
import { AccountActions, AccountFooter } from '../Account'
import type { Invite } from '../model'
import { createInvite, deleteTrip, editTrip, readTrip, recordVisit, refreshProfileCopy, removeMember, setTripArchived, tripRef, trips, type TripEntry } from './data'
import { recordFailure } from '../firebase/diagnostics'
import { inviteLink } from './invite'
import { TripExport } from './TripExport'
import { TripForm } from './TripForm'
import { TripWorkspace } from './TripWorkspace'
import { ServerWait, ShellHeader, useAction, useScreenSignal } from './ui'
import { ActionButton, CardAction, GroupCard, Icon, MoreMenu, TopBar, WarningLine } from '../ui/controls'
import { isDatabaseClosingError, returnAfterDeletion } from '../navigation'
import { formatDate, formatDateRange, formatDateTime } from '../ui/date-label'
import { countryName } from './countries'
import { timezoneDifference, timezoneName } from '../ui/timezone'
import { Avatar } from './ProfileEditor'
import { myProfile, useMemberTrips, usePersonalProfile } from './member-profile'
import { profileCopyChanges, type PersonalProfile } from './profile-copy'
import { tripAvatars } from './portraits'
import { PrepareOfflineEntry } from '../offline/PrepareOfflineEntry'
import { removePreparation } from '../offline/preparation-record'

export const TravelMap = lazyScreen(() => import('../map/TravelMap'))
const PhotoArchiveSettings = lazyScreen(() => import('../photos/PhotoArchiveSettings'))
const PrepareOffline = lazyScreen(() => import('../offline/PrepareOffline'), '無法確認行程資料，請確認網路後重試。')

function lastSeen(time: Timestamp) {
  const days = Math.max(0, Math.floor((Date.now() - time.toMillis()) / 86400000))
  if (days === 0) return '今天'
  if (days < 7) return days + ' 天前'
  return Math.floor(days / 7) + ' 週前'
}

function Invites({ id, uid, full, online }: { id: string, uid: string, full: boolean, online: boolean }) {
  const [items, setItems] = useState<{ code: string, data: Invite }[]>()
  const [failed, setFailed] = useState(false)
  const [selected, setSelected] = useState('')
  const [message, setMessage] = useState('')
  const cleanupOnOpen = useRef(online)
  const [now, setNow] = useState(Date.now)
  const action = useAction()
  useEffect(() => watchQuery(collection(tripRef(id), 'invites'), tripRef(id).path + '/invites', snapshot => {
    const entries = snapshot.docs.map(snap => ({ code: snap.id, data: snap.data() as Invite }))
    const time = Date.now()
    setNow(time)
    if (cleanupOnOpen.current && !snapshot.metadata.fromCache) {
      cleanupOnOpen.current = false
      if (navigator.onLine) for (const entry of entries) {
        if (entry.data.expiresAt.toMillis() <= time) void deleteDoc(doc(tripRef(id), 'invites', entry.code)).catch(() => {})
      }
    }
    setItems(entries.sort((a, b) => b.data.createdAt.toMillis() - a.data.createdAt.toMillis()))
  }, setFailed), [id])
  useEffect(() => {
    const next = Math.min(...(items ?? []).map(item => item.data.expiresAt.toMillis()).filter(time => time > now))
    if (!Number.isFinite(next)) return
    const timer = setTimeout(() => setNow(Date.now()), Math.max(1, next - Date.now()))
    return () => clearTimeout(timer)
  }, [items, now])
  const valid = items?.filter(item => item.data.expiresAt.toMillis() > now)
  const link = inviteLink({ tripId: id, code: selected })
  async function shareLink() {
    try {
      if (navigator.share) await navigator.share({ title: 'GuideMap 行程邀請', url: link })
      else { await navigator.clipboard.writeText(link); setMessage('已複製邀請連結。') }
    } catch (reason) {
      if (!(reason instanceof DOMException && reason.name === 'AbortError')) setMessage('請選取上方的完整連結手動複製。')
    }
  }
  return <div id="invite-traveler">
    {failed && <WarningLine>無法讀取邀請清單。</WarningLine>}
    {action.error && <WarningLine>{action.error}</WarningLine>}
    {!full && <ActionButton variant="primary" className={!online ? 'needs-network' : ''} disabled={action.busy || !online}
      onClick={() => void action.run(async () => {
      setSelected(await createInvite(id, uid)); setMessage('')
    }, '無法建立邀請，請確認網路與裝置時間後重試。', 'submit')}>邀請旅伴{!online && <small>需要網路</small>}</ActionButton>}
    <ServerWait action={action} />
    {selected && valid?.some(item => item.code === selected) && <div className="share">
      <label>邀請連結<input readOnly value={link} onFocus={e => e.target.select()} /></label>
      <button disabled={!online} onClick={() => void shareLink()}>{typeof navigator.share === 'function' ? '分享邀請連結' : '複製邀請連結'}</button>
      <small>邀請連結有效七天，只傳給要邀請的人。</small>
      {message && <p role="status">{message}</p>}
    </div>}
    <ul className="members">{valid?.map(({ code, data }) => <li key={code}>
      <div><strong>邀請連結 · {formatDate(data.createdAt.toDate())}建立</strong>
        <small>有效至 {formatDateTime(data.expiresAt.toDate())}</small></div>
      <MoreMenu inline label="邀請操作">{code !== selected &&
        <button disabled={!online} onClick={() => { setSelected(code); setMessage('') }}>顯示連結{!online && <small>需要網路</small>}</button>}
        <button className="danger" disabled={action.busy || !online} onClick={() => void action.run(async () => {
          await observeResult('寫入', doc(tripRef(id), 'invites', code).path, deleteDoc(doc(tripRef(id), 'invites', code)))
          if (selected === code) setSelected('')
        }, '撤銷失敗，請重試。', 'revoke')}>撤銷{!online && <small>需要網路</small>}</button></MoreMenu>
    </li>)}</ul>
    <ServerWait action={action} target="revoke" />
    <p className="ui-fine-print">每個邀請連結只供一人使用，7 天內有效；對方加入後會自動從清單移除。</p>
  </div>
}

function TripSettings({ trip, user, personal, restoreError }: {
  trip: TripEntry, user: User, personal?: PersonalProfile | null, restoreError?: string
}) {
  const { rows } = useMemberTrips(user.uid)
  const profile = myProfile(user, rows ?? [trip], personal)
  const avatars = tripAvatars(trip, { uid: user.uid, avatar: profile.avatar })
  const [editing, setEditing] = useState<TripEntry>()
  const [deleted, setDeleted] = useState<number>()
  const [prepare, setPrepare] = useState(false)
  const action = useAction()
  const online = useOnline()
  const owner = trip.ownerUid === user.uid
  const editable = trip.status === 'active'
  useEffect(() => {
    if (location.hash === '#invite-traveler' && owner && editable && online) document.getElementById('invite-traveler')?.scrollIntoView()
  }, [owner, editable, online])
  if (prepare) return <main className="sheet settings-sheet">
    <Suspense fallback={<p>正在讀取離線資料…</p>}>
      <PrepareOffline trip={trip} user={user} online={online} close={() => setPrepare(false)} restoreError={restoreError} />
    </Suspense>
  </main>
  if (editing && editable) return <main className="sheet settings-sheet"><TripForm initial={editing} restoreError={restoreError} cancel={() => setEditing(undefined)} save={async details => {
      await editTrip(trip.id, editing, details); setEditing(undefined)
    }} /></main>
  const networks = !online && <small>需要網路</small>
  function toggleArchived() {
    if (!online) { action.setError(offlineHint); return }
    if (editable && !window.confirm('封存後行程變為唯讀，所有成員都無法修改，並移到列表底部的「已封存」。照片照常保留。之後可取消封存。')) return
    void action.run(async () => {
      await setTripArchived(trip, editable)
      setEditing(undefined)
    }, editable ? '無法封存行程，請確認網路後再試一次。' : '無法取消封存，請確認網路後再試一次。', 'archive')
  }
  return <main className="sheet settings-sheet">
    <TopBar className="page-topbar" title={<h1>行程設定</h1>} subtitle={!editable ? '已封存 · 唯讀' : undefined}
      leading={<a className="ui-button ui-icon-button" href={'/trips/' + trip.id} data-back aria-label="返回行程地圖"><Icon name="back" /></a>} />
    {restoreError && <WarningLine>{restoreError}</WarningLine>}
    <GroupCard title="行程">
      <div className="inline-item"><strong>{trip.name}</strong>{editable && <ActionButton variant="small" disabled={!online} onClick={() => setEditing(trip)}>編輯{networks}</ActionButton>}</div>
      <dl><dt>日期</dt><dd>{formatDateRange(trip.startDate, trip.endDate)}</dd>
        {trip.countries.length > 0 && <><dt>國家</dt><dd>{trip.countries.map(code => countryName(code)).join('、')}</dd></>}
        <dt>當地時區</dt><dd>{timezoneName(trip.timezone)}
          <small className="settings-timezone-difference">{timezoneDifference(trip.timezone, trip.startDate, trip.endDate)}</small></dd></dl>
    </GroupCard>
    <GroupCard title={`成員 ${trip.memberUids.length}/3`}>
      <ul className="members">{trip.memberUids.map(uid => {
        const nameOf = (id: string) => id === user.uid ? profile.name : trip.memberNames[id]
        const name = nameOf(uid)
        const duplicates = trip.memberUids.filter(id => nameOf(id) === name)
        const identifier = duplicates.length > 1 ? '（同名成員 ' + (duplicates.indexOf(uid) + 1) + '）' : ''
        return <li key={uid}><div className="member-profile-line"><Avatar avatar={avatars.get(uid)!} /><div className="profile-name"><strong>{name}{identifier}{uid === user.uid && '（你）'}</strong>
          <small>{uid === trip.ownerUid ? '擁有者 · ' : ''}{trip.memberAuth[uid] === 'google' ? 'Google' : '邀請碼'}
          {' · 最後上線：' + lastSeen(trip.memberLastSeen[uid])}</small></div></div>
          {owner && editable && uid !== user.uid && <MoreMenu label={`成員 ${name} 操作`} inline><button className="danger"
            disabled={action.busy || !online} onClick={() => {
            if (window.confirm('確定移除「' + name + identifier + '」？')) {
              void action.run(() => removeMember(trip, uid), '移除失敗，請重新確認成員名單。', 'remove-member')
            }
          }}>移除{networks}</button></MoreMenu>}</li>
      })}</ul>
      <ServerWait action={action} target="remove-member" />
      {owner && editable && <Invites id={trip.id} uid={user.uid} full={trip.memberUids.length === 3} online={online} />}
    </GroupCard>
    <GroupCard title="離線" rows>
      <PrepareOfflineEntry trip={trip} user={user} open={() => setPrepare(true)} />
    </GroupCard>
    <GroupCard title="資料" rows><TripExport id={trip.id} online={online} action={action} />
      {owner && <Suspense fallback={null}><PhotoArchiveSettings trip={trip} uid={user.uid} online={online} action={action} /></Suspense>}
    </GroupCard>
    {action.error && <WarningLine>{action.error}</WarningLine>}
    {owner && !editable && <ActionButton variant="primary" className={!online ? 'needs-network' : undefined} aria-disabled={!online}
      disabled={action.busy} onClick={toggleArchived}>取消封存{networks}</ActionButton>}
    {!editable && <ServerWait action={action} target="archive" />}
    {owner && <GroupCard rows>
      {editable && <CardAction className={!online ? 'needs-network' : undefined} aria-disabled={!online}
        disabled={action.busy} onClick={toggleArchived}>封存行程{networks}</CardAction>}
      {editable && <ServerWait action={action} target="archive" />}
      <CardAction destructive className={!online ? 'needs-network' : undefined} aria-disabled={!online} disabled={action.busy} onClick={() => {
        if (!online) { action.setError(offlineHint); return }
        if (!window.confirm('確定永久刪除「' + trip.name + '」及每天的安排、地點、照片、連線、方案與邀請？')) return
        let unarchived = false
        void action.run(async () => {
          setDeleted(0)
          try {
            if (!editable) { await setTripArchived(trip, false); unarchived = true }
            action.signal.throwIfAborted()
            await deleteTrip(trip.id, count => { if (!action.signal.aborted) setDeleted(count) })
            if (!action.signal.aborted) returnAfterDeletion(trip.id)
          } finally { if (!action.signal.aborted) setDeleted(undefined) }
        }, () => unarchived
          ? '刪除未完成，行程已取消封存。請連網後再次刪除剩下的資料。'
          : editable ? '刪除未完成，請連網後再次刪除剩下的資料。'
            : '無法取消封存，請確認網路後再試一次。', 'delete')
      }}>刪除行程{networks}</CardAction>
      <ServerWait action={action} target="delete" />
      {deleted !== undefined && <p role="status">正在刪除行程，已刪除 {deleted} 筆資料…</p>}
    </GroupCard>}
  </main>
}

function MemberView({ id, settings, user, restoreError }: { id: string, settings: boolean, user: User, restoreError?: string }) {
  const signal = useScreenSignal()
  const personal = usePersonalProfile(user.uid)
  const online = useOnline()
  const attempted = useRef(new Set<string>())
  const [fromServer, setFromServer] = useState(false)
  const [trip, setTrip] = useState<TripEntry | null>()
  const [visitError, setVisitError] = useState(false)
  const [retrying, setRetrying] = useState(false)
  useEffect(() => {
    let visited = !navigator.onLine
    const ref = tripRef(id)
    const stop = watchSnapshots<DocumentSnapshot>(ref.path, (next, fail) =>
      onSnapshot(ref, { includeMetadataChanges: true }, next, fail), snap => {
      const data = snap.data({ serverTimestamps: 'estimate' }) as TripEntry | undefined
      if (!data?.memberUids.includes(user.uid)) return
      const entry = readTrip(id, data)
      setTrip(entry)
      setFromServer(!snap.metadata.fromCache && !snap.metadata.hasPendingWrites)
      if (!visited && entry.status === 'active' && !snap.metadata.fromCache && !snap.metadata.hasPendingWrites) {
        visited = true
        void recordVisit(entry, user.uid, signal).catch(error => {
          if (!signal.aborted && navigator.onLine && !isDatabaseClosingError(error)) setVisitError(true)
        })
        void finishMembershipUpgrade(user, signal).catch(() => {})
      }
    }, retrying => {
      setRetrying(retrying)
      if (retrying) setFromServer(false)
    }, {
      missing: snap => !snap.get('memberUids')?.includes(user.uid),
      verify: async () => {
        // A denied document read alone cannot distinguish lost membership from
        // failed attestation. An authorized, filtered server query can.
        await ensureAppCheck(true)
        signal.throwIfAborted()
        const membership = query(trips, where('memberUids', 'array-contains', user.uid))
        const result = await getDocsFromServer(membership)
        if (!result.metadata.fromCache) receivedServerSnapshot()
        return !result.metadata.fromCache && !result.metadata.hasPendingWrites && !result.docs.some(row => row.id === id)
      },
      lost: () => { removePreparation(user.uid, id); setTrip(null); setRetrying(false) },
    })
    return stop
  }, [id, user.uid, signal])
  useEffect(() => {
    if (!online || !fromServer || !personal?.fromServer || !trip) return
    const uid = user.uid
    const changes = profileCopyChanges(uid, trip, personal.data)
    if (!changes) return
    const difference = JSON.stringify([
      changes.name && [trip.memberNames[uid], changes.name],
      changes.avatar && [trip.memberAvatars?.[uid], changes.avatar],
    ])
    if (attempted.current.has(difference)) return
    attempted.current.add(difference)
    void refreshProfileCopy(id, uid, signal).catch(error => {
      if (!signal.aborted) recordFailure('寫入', tripRef(id).path, error)
    })
  }, [online, fromServer, personal, trip, id, user.uid, signal])
  if (!trip) return <main className="sheet"><ShellHeader /><h1>行程</h1>
    {restoreError && <WarningLine>{restoreError}</WarningLine>}
    {trip === null ? <p role="alert">無法開啟這個行程。請確認登入帳號與成員資格。</p> : <p role="status">{retrying ? '正在重新連線…' : '正在讀取行程…'}</p>}
  </main>
  const notice = retrying ? '正在重新連線…' : visitError ? '最後上線時間尚未同步。' : undefined
  return <>{settings ? <>{notice && <div className="visit-error" role="status">{notice}</div>}<TripSettings trip={trip} user={user} personal={personal?.data} restoreError={restoreError} /></> :
    <TripWorkspace key={trip.id + '/' + trip.status} trip={trip} uid={user.uid} MapView={TravelMap} notice={notice} restoreError={restoreError} />}
  </>
}
export function TripScreen({ user, id, settings, restoreError }: { user: User | null, id: string, settings: boolean, restoreError?: string }) {
  return user ? <MemberView key={user.uid + '/' + id} id={id} settings={settings} user={user} restoreError={restoreError} /> : <main className="sheet">
    <ShellHeader /><h1>開啟行程</h1><p>請使用已加入此行程的 Google 帳號登入。</p><AccountActions user={null} restoreError={restoreError} />
    <AccountFooter />
  </main>
}
