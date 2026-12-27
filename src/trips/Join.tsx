import { offlineHint, useNetworkMessage, useOnline } from './online'
import { observeResult } from '../firebase/operations'
import { signInAnonymously, type User } from 'firebase/auth'
import { getDocFromServer } from 'firebase/firestore'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AccountActions } from '../Account'
import { auth } from '../firebase/client'
import { joinTrip, profileRef, tripRef } from './data'
import { optionalServerDocument } from './server-data'
import { chosenPortrait } from './portraits'
import { inviteText, isAppleMobile, isStandalone, parseInvitation, type Invitation } from './invite'
import { ServerWait, useAction } from './ui'
import { ActionButton, BottomSheet, GroupCard, WarningLine } from '../ui/controls'
import { isDatabaseClosingError, navigate } from '../navigation'
import { useFormDismiss } from '../ui/form-dismiss'
import { myProfile, useMemberTrips, usePersonalProfile } from './member-profile'
import { inviteMembership } from './invite-membership'

export function InviteEntry({ trigger }: { trigger?: (open: () => void) => ReactNode } = {}) {
  const online = useOnline()
  const [open, setOpen] = useState(false)
  const [prefill, setPrefill] = useState('')
  const [edited, setEdited] = useState<string>()
  const [message, setMessage] = useNetworkMessage()
  const generation = useRef(0)
  useEffect(() => () => { generation.current++ }, [])
  const value = edited ?? prefill
  const dismiss = useFormDismiss(open ? value : prefill, prefill)
  const invite = parseInvitation(value)
  async function paste() {
    const requestId = ++generation.current
    setMessage('')
    try {
      const text = await navigator.clipboard.readText()
      if (requestId !== generation.current) return
      if (!parseInvitation(text)) { setMessage('剪貼簿裡不是邀請連結，請重新複製'); return }
      setPrefill(text)
      setEdited(undefined)
      setMessage('')
    } catch { if (requestId === generation.current) setMessage('無法讀取剪貼簿，請長按輸入框貼上') }
  }
  const close = () => { generation.current++; setOpen(false); setMessage('') }
  const request = () => {
    if (!online) { setMessage(offlineHint); return }
    setPrefill('')
    setEdited(undefined)
    setMessage('')
    setOpen(true)
  }
  return <>
    {trigger ? trigger(request) : <ActionButton className={online ? undefined : 'needs-network'} aria-disabled={!online} onClick={request}>
      我有邀請碼{!online && <small>需要網路</small>}</ActionButton>}
    {!open && message && <WarningLine>{message}</WarningLine>}
    {open && <BottomSheet title="我有邀請碼" close={() => dismiss.request(close)}><form className="sheet-form" onSubmit={event => {
      event.preventDefault()
      generation.current++
      if (invite) navigate('/join/' + inviteText(invite))
      else setMessage('邀請格式不正確，請貼上完整連結或含行程編號的邀請碼。')
    }}>
      <GroupCard rows><div className="ui-field-row invite-paste-row">
        <input aria-label="邀請連結或邀請碼" placeholder="邀請連結或邀請碼"
          value={value} autoCapitalize="none" spellCheck={false}
          onChange={event => { generation.current++; setEdited(event.target.value); setMessage('') }} />
        <ActionButton variant="small" onClick={() => void paste()}>貼上</ActionButton>
      </div>{message && <WarningLine>{message}</WarningLine>}</GroupCard>
      <ActionButton type="submit" variant="primary">確認邀請</ActionButton>
    </form></BottomSheet>}
    {dismiss.confirmation}
  </>
}

const install = '在 iPhone 的 Safari 點「分享」，選「加入主畫面」，再從主畫面開啟 GuideMap。'
export function Join({ invitation, user, restoreError }: { invitation: Invitation, user: User | null, restoreError?: string }) {
  const online = useOnline()
  const apple = isAppleMobile(navigator.userAgent, navigator.maxTouchPoints)
  const standalone = apple && isStandalone()
  const uid = user?.uid
  const { rows, fromServer } = useMemberTrips(uid)
  const [timedOutUid, setTimedOutUid] = useState<string>()
  useEffect(() => {
    setTimedOutUid(undefined)
    if (!uid) return
    const timer = setTimeout(() => setTimedOutUid(uid), 10_000)
    return () => clearTimeout(timer)
  }, [uid])
  const personal = usePersonalProfile(uid)
  const profile = user && myProfile(user, rows, personal?.data)
  const [editedName, setName] = useState<string>()
  const name = editedName ?? profile?.name.slice(0, 60) ?? ''
  const [confirmed, setConfirmed] = useState(false)
  const [copied, setCopied] = useState('')
  const [joined, setJoined] = useState(false)
  const action = useAction()
  const membership = inviteMembership({
    signedIn: !!uid, fromServer, listed: rows?.some(row => row.id === invitation.tripId) ?? false,
    offline: !online, timedOut: !!uid && timedOutUid === uid, submitting: action.busy,
  })
  const defaultName = profile?.name.slice(0, 60) ?? ''
  const dismiss = useFormDismiss(joined || personal?.data || membership === 'member' ? defaultName : name, defaultName)
  const google = !!user && !user.isAnonymous
  const value = inviteText(invitation)
  async function accept() {
    if (!navigator.onLine) { action.setError(offlineHint); return }
    if (!confirmed || !name.trim() || (!google && !standalone)) return
    const current = auth.currentUser ?? (await signInAnonymously(auth)).user
    action.signal.throwIfAborted()
    const saved = (await optionalServerDocument(profileRef(current.uid))).data()
    action.signal.throwIfAborted()
    if (auth.currentUser?.uid !== current.uid) return
    try {
      await joinTrip(invitation.tripId, invitation.code, current, {
        name: saved?.name ?? name.trim(),
        avatar: saved ? chosenPortrait(saved.avatar)?.code : profile?.chosen,
      }, !saved)
    } catch (reason) {
      if (action.signal.aborted || isDatabaseClosingError(reason)) return
      // A retried submission may already have reached Firestore.
      const existing = await observeResult('讀取', tripRef(invitation.tripId).path, getDocFromServer(tripRef(invitation.tripId))).catch(() => null)
      if (action.signal.aborted) return
      if (!existing?.data()?.memberUids.includes(current.uid)) {
        if (reason && typeof reason === 'object' && 'code' in reason && reason.code === 'permission-denied') {
          action.setError('這個邀請已被使用或已失效，請向擁有者索取新的邀請連結')
          return
        }
        throw reason
      }
    }
    if (!action.signal.aborted) setJoined(true)
  }
  if (joined) return <><h1>已加入行程</h1>
    {apple && !standalone && <p>{install}在主畫面 App 登入同一個 Google 帳號即可開啟行程。</p>}
    <a className={apple ? 'action' : 'ui-button ui-primary'} href={'/trips/' + invitation.tripId}>開啟行程</a>
    {!apple && <p className="ui-fine-print">之後要在 iPhone 使用：用 Safari 開啟 <a href="https://travel-map-ba5ce.web.app">https://travel-map-ba5ce.web.app</a>，點「分享」選「加入主畫面」，從主畫面開啟 GuideMap 後登入同一個 Google 帳號。</p>}</>
  if (membership === 'checking' || (uid && !personal && online && timedOutUid !== uid && !action.busy)) {
    return <p role="status">正在確認行程資料…</p>
  }
  if (membership === 'member') return <><h1>你已經是這個行程的成員</h1>
    <a className="ui-button ui-primary" href={'/trips/' + invitation.tripId}>開啟行程</a></>
  return <>
    <h1>加入行程</h1>
    {google || (apple && user) ? restoreError && <WarningLine>{restoreError}</WarningLine>
      : <AccountActions user={user} part="sign-in" restoreError={restoreError} signInNote={!apple &&
        <p className="ui-fine-print">在電腦上請用 Google 帳號加入。只用邀請碼加入需在 iPhone 或 iPad 的主畫面 App 進行。</p>} />}
    {apple && !google && <section><h2>只用邀請碼加入</h2>
      <p>不登入的身分只存在這台裝置的 App 裡。刪除 App、換裝置或清除資料後，需要請擁有者重新邀請。</p>
      {!standalone && <><p>{install}在首頁點「我有邀請碼」。</p>
        <label>邀請碼<input readOnly value={value} onFocus={e => e.target.select()} /></label>
        <button onClick={async () => {
          try { await navigator.clipboard.writeText(value); setCopied('已複製邀請碼。') }
          catch { setCopied('無法複製，請選取上方的邀請碼手動複製。') }
        }}>複製邀請碼</button>{copied && <p role="status">{copied}</p>}
      </>}
    </section>}
    {(google || standalone) && <form onSubmit={event => {
      event.preventDefault()
      void action.run(accept, '加入失敗。請確認網路、邀請是否仍有效，以及行程是否已有三位成員。', 'submit')
    }}>
      {personal?.data ? <p>將以「{personal.data.name}」加入<br />
        <span className="ui-fine-print">名稱與頭像可在帳號設定修改</span></p>
        : <label>顯示名稱<input maxLength={60} required value={name} onChange={e => setName(e.target.value)} /></label>}
      <label className="check"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />我確認要使用這份邀請加入行程</label>
      <button className={online ? "primary" : "needs-network"} disabled={action.busy || !confirmed || !name.trim()}>加入行程</button>
      <ServerWait action={action} />
      {action.error && <p role="alert">{action.error}</p>}
    </form>}
    {dismiss.confirmation}
  </>
}
