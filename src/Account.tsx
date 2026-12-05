import { onIdTokenChanged, signOut, type User } from 'firebase/auth'
import { useEffect, useState } from 'react'
import { authError, googleAccount, restoreAccount } from './firebase/account'
import { auth } from './firebase/client'
import { diagnosticsEnabled } from './firebase/diagnostics'
import { FinePrint } from './ui/controls'

export function useAccount() {
  const [user, setUser] = useState<User | null>()
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const unsubscribe = onIdTokenChanged(auth, setUser)
    restoreAccount().catch(reason => setError(authError(reason))).finally(() => setReady(true))
    return unsubscribe
  }, [])
  return { user, ready: ready && user !== undefined, error }
}

export function AccountFooter({ showDiagnosticSwitch = false }: { showDiagnosticSwitch?: boolean }) {
  return <footer className="account-footer">
    {showDiagnosticSwitch && <a href={diagnosticsEnabled ? '/?diag=0' : '/?diag=1'}>{diagnosticsEnabled ? '關閉同步診斷' : '開啟同步診斷'}</a>}
    <FinePrint>本 App 受 reCAPTCHA 保護</FinePrint>
  </footer>
}

export function AccountActions({ user }: { user: User | null }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function perform(action: () => Promise<void>) {
    setError('')
    setBusy(true)
    try { await action() } catch (reason) { setError(authError(reason)) }
    finally { setBusy(false) }
  }
  const action = user?.isAnonymous ? '改用 Google 帳號保存身分' : '使用 Google 登入'
  return <div className="account-actions">
    {(!user || user.isAnonymous) && <>
      <button className="primary" disabled={busy} onClick={() => void perform(() => googleAccount('redirect'))}>{action}</button>
      <details><summary>其他登入方式</summary>
        <button disabled={busy} onClick={() => void perform(() => googleAccount('popup'))}>{action}（彈出視窗）</button>
      </details>
    </>}
    {user && <button disabled={busy} onClick={() => {
      if (!user.isAnonymous || window.confirm('登出後此身分無法找回，需要請擁有者重新邀請。確定登出？')) {
        void perform(() => signOut(auth))
      }
    }}>登出</button>}
    {error && <p role="alert">{error}</p>}
  </div>
}
