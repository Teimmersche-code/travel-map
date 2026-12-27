import { beginOperation } from './app-update'
import { onIdTokenChanged, signOut, type User } from 'firebase/auth'
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { authError, googleAccount, restoreAccount, takeRedirectError } from './firebase/account'
import { auth } from './firebase/client'
import { diagnosticsEnabled } from './firebase/diagnostics'
import { DiagnosticsButton } from './firebase/DiagnosticsPanel'
import { ActionButton, CardAction, FinePrint, GroupCard, Icon, TopBar, WarningLine } from './ui/controls'
import { getFontSize, setFontSize, subscribeFontSize, type FontSize } from './ui/font-size'
import { Avatar, useProfileEdit } from './trips/ProfileEditor'
import { myProfile, useMemberTrips, usePersonalProfile } from './trips/member-profile'
import { isDatabaseClosingError, leavePage } from './navigation'

export function useAccount() {
  const [user, setUser] = useState<User | null>()
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const unsubscribe = onIdTokenChanged(auth, setUser)
    const redirectError = takeRedirectError()
    restoreAccount().catch(reason => {
      if (!isDatabaseClosingError(reason)) setError(authError(reason))
    }).finally(() => {
      if (redirectError) setError(redirectError)
      setReady(true)
    })
    return unsubscribe
  }, [])
  return { user, ready: ready && user !== undefined, error }
}

export function AccountFooter({ showDiagnosticSwitch = false }: { showDiagnosticSwitch?: boolean }) {
  return <footer className="account-footer">
    {showDiagnosticSwitch && <label className="diagnostic-switch">
      <input type="checkbox" role="switch" checked={diagnosticsEnabled}
        onChange={event => void leavePage('/settings?diag=' + (event.currentTarget.checked ? '1' : '0'))} />同步診斷</label>}
    {showDiagnosticSwitch && <DiagnosticsButton inSettings />}
    <FinePrint>本 App 受 reCAPTCHA 保護</FinePrint>
  </footer>
}

export function AccountActions({ user, part = 'both', children, restoreError, signInNote }: {
  user: User | null; part?: 'sign-in' | 'sign-out' | 'both'; children?: ReactNode; restoreError?: string; signInNote?: ReactNode;
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  async function perform(action: () => Promise<void>) {
    setError('')
    const finish = beginOperation()
    setBusy(true)
    try { await action() } catch (reason) {
      if (!isDatabaseClosingError(reason)) setError(authError(reason))
    }
    finally { setBusy(false); finish() }
  }
  const action = user?.isAnonymous ? '改用 Google 帳號保存身分' : '使用 Google 登入'
  const canSignIn = part !== 'sign-out' && (!user || user.isAnonymous)
  const signInError = error ?? restoreError
  return <div className="account-actions">
    {canSignIn && <>
      {signInError && <WarningLine>{signInError}</WarningLine>}
      <ActionButton variant="primary" disabled={busy} onClick={() => void perform(() => googleAccount('redirect'))}>{action}</ActionButton>
      {signInNote}
      <ActionButton className="text-action account-popup" disabled={busy} onClick={() => void perform(() => googleAccount('popup'))}>
        <span>登入完又回到這裡？</span><wbr /><span>換一種方式登入</span>
      </ActionButton>
      {children}
    </>}
    {part !== 'sign-in' && user && <CardAction disabled={busy} onClick={() => {
      if (!user.isAnonymous || window.confirm('登出後此身分無法找回，需要請擁有者重新邀請。確定登出？')) {
        void perform(() => signOut(auth))
      }
    }}>登出</CardAction>}
    {!canSignIn && error && <WarningLine>{error}</WarningLine>}
  </div>
}

const sizeLabels = { small: '小', standard: '標準', large: '大' }
export function AccountProfile({ user, restoreError }: { user: User; restoreError?: string }) {
  const fontSize = useSyncExternalStore(subscribeFontSize, getFontSize)
  const { rows, fromServer } = useMemberTrips(user.uid)
  const personal = usePersonalProfile(user.uid)
  const profile = myProfile(user, rows, personal?.data)
  const editor = useProfileEdit(user.uid, profile, !!personal?.fromServer && (personal.data !== null || fromServer))
  return <>
    <TopBar className="page-topbar" title={<h1>帳號設定</h1>}
      leading={<a className="ui-button ui-icon-button" href="/" data-back aria-label="返回我的行程"><Icon name="back" /></a>} />
    {!user.isAnonymous && restoreError && <WarningLine>{restoreError}</WarningLine>}
    <GroupCard><div className="profile-line"><Avatar avatar={profile.avatar} /><div className="profile-name"><strong>{profile.name}</strong>
      <div className="ui-fine-print">{user.isAnonymous ? '只存在這台裝置' : [user.email, 'Google'].filter(Boolean).join(' · ')}</div></div>
      {editor.button}</div>
      {editor.feedback}
      {user.isAnonymous && <AccountActions user={user} part="sign-in" restoreError={restoreError} />}</GroupCard>
    <GroupCard title="字級（這台裝置）"><div role="group" aria-label="字級" className="font-switch">
      {(Object.keys(sizeLabels) as FontSize[]).map(size => <ActionButton key={size} aria-pressed={size === fontSize}
        onClick={() => setFontSize(size)}>{sizeLabels[size]}</ActionButton>)}
    </div><div className="font-preview"><strong>標題文字</strong><span>內文文字</span><small>小字說明</small></div></GroupCard>
  </>
}
