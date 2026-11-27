import { useCallback, useEffect, useRef, useState } from 'react'
import {
  GoogleAuthProvider, getRedirectResult, linkWithPopup, linkWithRedirect, onAuthStateChanged,
  signInAnonymously, signInWithPopup, signOut, type User
} from 'firebase/auth'
import {
  FieldPath, Timestamp, addDoc, arrayUnion, collection, doc, getDocFromServer,
  serverTimestamp, setDoc, updateDoc
} from 'firebase/firestore'
import { auth, localEmulator, spikeFirestore } from './firebase-client'
import { inviteLink, inviteText, newInviteCode, parseInviteCode, type InviteCode } from './invite-code'

const lastTripKey = 'spike-invite-trip'
const pendingKey = 'spike-invite-redirect'
const provider = () => new GoogleAuthProvider().setCustomParameters({ prompt: 'select_account' })
type Membership = { tripId: string, name: string, owner: boolean, names: Record<string, string> }
type PendingLink = { tripId: string, uid: string }
type InviteProps = { record: (result: string) => void, standalone: boolean, incoming?: InviteCode }

function failureMessage(error: unknown) {
  if (error && typeof error === 'object' && 'code' in error) return String(error.code)
  return error instanceof Error ? error.message : '操作失敗'
}

async function copyText(value: string, setMessage: (message: string) => void) {
  try {
    await navigator.clipboard.writeText(value)
    setMessage('已複製')
  } catch {
    setMessage('剪貼簿無法寫入，請直接選取文字複製。')
  }
}

function JoinOnHomeScreen({ incoming }: { incoming?: InviteCode }) {
  const [message, setMessage] = useState('')
  return <section>
    <h3>從主畫面加入</h3>
    <p>在 iPhone Safari 點「分享」→「加入主畫面」。從主畫面開啟「地圖驗證」，進入「邀請碼加入」，再點「我有邀請碼」。</p>
    <p>只用邀請碼加入時，身分存於這支手機的主畫面 App。移除 App、換手機或清除資料後，請擁有者重新邀請，或先將身分連結到 Google。</p>
    {incoming && <>
      <label>邀請碼 <input readOnly value={inviteText(incoming)}/></label>
      <button onClick={() => void copyText(inviteText(incoming), setMessage)}>複製邀請碼</button>
      <span role="status">{message}</span>
    </>}
  </section>
}

async function membershipFor(tripId: string, uid: string): Promise<Membership> {
  const snapshot = await getDocFromServer(doc(spikeFirestore(), 'trips', tripId))
  const trip = snapshot.data()
  if (!trip?.memberUids.includes(uid)) throw new Error('Firestore 未回報目前身分為成員')
  return { tripId, name: trip.name, owner: trip.ownerUid === uid, names: trip.memberNames }
}

export function InviteTest(props: InviteProps) {
  if (props.incoming && !props.standalone) return <JoinOnHomeScreen incoming={props.incoming}/>
  return <InviteFlow {...props}/>
}

function InviteFlow({ record, standalone, incoming }: InviteProps) {
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const [membership, setMembership] = useState<Membership>()
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [tripName, setTripName] = useState('星港測試行程')
  const [ownerName, setOwnerName] = useState('北辰')
  const [guestName, setGuestName] = useState('')
  const [created, setCreated] = useState<{ link: string, expires: Date }>()
  const [showJoin, setShowJoin] = useState(Boolean(incoming))
  const [value, setValue] = useState(incoming ? inviteText(incoming) : '')
  const [confirmed, setConfirmed] = useState(false)
  const invite = parseInviteCode(value)

  const verify = useCallback(async (tripId: string, uid: string, action: string) => {
    const result = await membershipFor(tripId, uid)
    if (auth.currentUser?.uid !== uid) throw new Error('讀取期間登入身分已變更')
    setMembership(result)
    localStorage.setItem(lastTripKey, tripId)
    record(action + '：UID ' + uid + '，Firestore 成員資格已確認')
    return result
  }, [record])

  const finishLink = useCallback(async (previous: PendingLink, linked: User, method: string) => {
    if (linked.uid !== previous.uid || linked.isAnonymous ||
      !linked.providerData.some(identity => identity.providerId === 'google.com')) {
      throw new Error('連結後 UID 或 Google 身分與預期不符')
    }
    setUser(linked)
    await verify(previous.tripId, linked.uid, method + ' 連結 Google，UID 不變')
  }, [verify])

  useEffect(() => {
    let active = true
    const pending = standalone ? localStorage.getItem(pendingKey) : null
    const unsubscribe = onAuthStateChanged(auth, current => {
      if (!active) return
      setUser(current)
      setMembership(undefined)
      setCreated(undefined)
      if (pending || !current) return
      const tripId = localStorage.getItem(lastTripKey)
      if (tripId) verify(tripId, current.uid, '開頁檢查成員').catch(error => {
        if (active && auth.currentUser?.uid === current.uid) {
          record('開頁檢查成員失敗：' + failureMessage(error))
        }
      })
    })
    async function resume() {
      try {
        await auth.authStateReady()
        if (!pending || !active) return
        const previous: PendingLink = JSON.parse(pending)
        const result = await getRedirectResult(auth)
        if (!active) return
        if (!result) throw new Error('未收到 Google redirect 連結結果')
        await finishLink(previous, result.user, 'redirect')
      } catch (error) {
        if (active) {
          setError(failureMessage(error))
          record('redirect 檢查失敗：' + failureMessage(error))
          const current = auth.currentUser
          const tripId = localStorage.getItem(lastTripKey)
          if (current && tripId) await verify(tripId, current.uid, '開頁檢查成員').catch(() => {})
        }
      } finally {
        if (active) {
          if (pending) localStorage.removeItem(pendingKey)
          setReady(true)
        }
      }
    }
    void resume()
    return () => { active = false; unsubscribe() }
  }, [finishLink, record, standalone, verify])

  async function run(label: string, action: () => Promise<void>) {
    if (!ready || running.current) return
    running.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await action()
    } catch (error) {
      const message = failureMessage(error)
      setError(label + '失敗：' + message)
      record(label + '失敗：' + message)
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  async function createTrip() {
    const owner = auth.currentUser
    if (!owner || owner.isAnonymous) throw new Error('請先使用擁有者的 Google 帳號登入')
    const name = tripName.trim()
    const displayName = ownerName.trim()
    if (!name || !displayName) throw new Error('請輸入虛構行程名稱與顯示名稱')
    const trip = await addDoc(collection(spikeFirestore(), 'trips'), {
      name, ownerUid: owner.uid, memberUids: [owner.uid],
      memberNames: { [owner.uid]: displayName }, memberAuth: { [owner.uid]: 'google' },
      lastJoinCode: null, status: 'active'
    })
    await verify(trip.id, owner.uid, '擁有者建立行程')
    setCreated(undefined)
  }

  async function createInvite() {
    if (!membership?.owner || !auth.currentUser) throw new Error('請先建立測試行程')
    const code = newInviteCode()
    // Leave room for a small client clock lead while Rules enforce a seven-day limit.
    const expires = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 7 * 24 * 60 * 60 * 1000)
    await setDoc(doc(spikeFirestore(), 'trips', membership.tripId, 'invites', code), {
      createdAt: serverTimestamp(), createdBy: auth.currentUser.uid, expiresAt: Timestamp.fromDate(expires)
    })
    setCreated({ link: inviteLink({ tripId: membership.tripId, code }), expires })
    record('已建立邀請，效期至 ' + expires.toISOString())
  }

  async function join() {
    if (!standalone || !invite || !confirmed || !guestName.trim()) throw new Error('請在主畫面 App 確認邀請碼與顯示名稱')
    const current = auth.currentUser ?? (await signInAnonymously(auth)).user
    const method = current.isAnonymous ? 'code' : 'google'
    const reference = doc(spikeFirestore(), 'trips', invite.tripId)
    try {
      await updateDoc(reference,
        'memberUids', arrayUnion(current.uid),
        new FieldPath('memberNames', current.uid), guestName.trim(),
        new FieldPath('memberAuth', current.uid), method,
        'lastJoinCode', invite.code)
    } catch (error) {
      if (failureMessage(error) !== 'permission-denied') throw error
      // A retry can arrive after the original write was committed.
      await verify(invite.tripId, current.uid, '重新確認既有成員').catch(() => { throw error })
      return
    }
    await verify(invite.tripId, current.uid, method === 'code' ? '匿名登入並加入' : '以 Google 身分加入')
  }

  async function upgrade(method: 'popup' | 'redirect') {
    const current = auth.currentUser
    if (!current?.isAnonymous || !membership) throw new Error('請先以匿名身分加入行程')
    const previous = { uid: current.uid, tripId: membership.tripId }
    if (method === 'popup') {
      const result = await linkWithPopup(current, provider())
      await finishLink(previous, result.user, method)
      return
    }
    localStorage.setItem(pendingKey, JSON.stringify(previous))
    try {
      await linkWithRedirect(current, provider())
    } catch (error) {
      localStorage.removeItem(pendingKey)
      throw error
    }
  }

  const disabled = busy || !ready
  return <section>
    {localEmulator && <p>本機 Firebase Emulator</p>}
    {!incoming && <section>
      <h3>擁有者建立行程與邀請</h3>
      {!user && <button disabled={disabled} onClick={() => void run('Google 登入', async () => {
        const result = await signInWithPopup(auth, provider())
        record('Google 登入：UID ' + result.user.uid)
      })}>Google 登入</button>}
      {user && !user.isAnonymous && <>
        <label>虛構行程名稱 <input value={tripName} maxLength={100} onChange={event => setTripName(event.target.value)}/></label>
        <label>擁有者顯示名稱 <input value={ownerName} maxLength={60} onChange={event => setOwnerName(event.target.value)}/></label>
        <button disabled={disabled} onClick={() => void run('建立行程', createTrip)}>建立測試行程</button>
        <button disabled={disabled} onClick={() => void run('登出 Google', () => signOut(auth))}>登出 Google</button>
      </>}
      {membership?.owner && <button disabled={disabled} onClick={() => void run('建立邀請', createInvite)}>建立邀請</button>}
      {created && <>
        <label>邀請連結 <input readOnly value={created.link}/></label>
        <p>有效至 {created.expires.toLocaleString('zh-TW')}。只傳給要邀請的人。</p>
        <button onClick={() => void copyText(created.link, setMessage)}>複製邀請連結</button>
        {typeof navigator.share === 'function' && <button onClick={() => void navigator.share({ url: created.link })
          .catch(reason => { if (reason?.name !== 'AbortError') setMessage('無法開啟分享選單') })}>分享邀請</button>}
      </>}
    </section>}
    {standalone ? <section>
      <h3>旅伴加入</h3>
      <button disabled={disabled} onClick={() => setShowJoin(true)}>我有邀請碼</button>
      {showJoin && <>
        <p>可以貼上完整邀請連結，或由「複製邀請碼」取得的行程 ID／邀請碼。</p>
        <button disabled={disabled} onClick={() => void run('讀取剪貼簿', async () => {
          const clipboard = await navigator.clipboard.readText()
          const parsed = parseInviteCode(clipboard)
          if (!parsed) throw new Error('剪貼簿未包含本站邀請連結或邀請碼')
          setValue(inviteText(parsed))
          setConfirmed(false)
          record('已讀取剪貼簿，等待使用者確認')
        })}>從剪貼簿讀取</button>
        <label>邀請連結或邀請碼 <input value={value} autoComplete="off" autoCapitalize="none"
          onChange={event => { setValue(event.target.value); setConfirmed(false) }}/></label>
        <label><input type="checkbox" disabled={!invite || disabled} checked={confirmed}
          onChange={event => setConfirmed(event.target.checked)}/> 我確認使用這個邀請碼</label>
        <label>旅伴顯示名稱 <input value={guestName} maxLength={60} onChange={event => setGuestName(event.target.value)}/></label>
        <button disabled={disabled || !confirmed || !invite || !guestName.trim()}
          onClick={() => void run('加入行程', join)}>加入行程</button>
      </>}
    </section> : <JoinOnHomeScreen/>}
    {membership && <>
      <h3>目前成員資格</h3>
      <p>行程「{membership.name}」，已讀取 Firestore 成員資格。UID {user?.uid}</p>
      <ul>{Object.entries(membership.names).map(([uid, name]) => <li key={uid}>{name}{uid === user?.uid ? '（自己）' : ''}</li>)}</ul>
      <button disabled={disabled} onClick={() => void run('手動檢查成員', async () => {
        const current = auth.currentUser
        if (current) await verify(membership.tripId, current.uid, '手動檢查成員')
      })}>檢查成員資格</button>
      {standalone && user?.isAnonymous && <div>
        <p>用擁有者以外的 Google 帳號連結目前的匿名身分。</p>
        <button disabled={disabled} onClick={() => void run('popup 連結', () => upgrade('popup'))}>連結 Google（popup）</button>
        <button disabled={disabled} onClick={() => void run('redirect 連結', () => upgrade('redirect'))}>連結 Google（redirect）</button>
      </div>}
    </>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
  </section>
}
