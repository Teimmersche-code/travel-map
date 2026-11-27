import { useEffect, useState } from 'react'
import {
  getRedirectResult, GoogleAuthProvider, onIdTokenChanged, signInWithPopup, signInWithRedirect,
  signOut, type User
} from 'firebase/auth'
import { auth, authDomains, changeAuthDomain } from './firebase-client'

export const googleRedirectKey = 'spike-google-sign-in-redirect'
const previousKey = 'spike-google-last-sign-in'
const domain = auth.app.options.authDomain
type Method = 'popup' | 'redirect'

export function GoogleAuthTest({ record }: { record: (result: string) => void }) {
  const [user, setUser] = useState<User | null>()
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  function show(result: string) {
    setMessage(result)
    record(result)
  }

  function complete(method: Method, signedIn: User) {
    if (!signedIn.providerData.some(identity => identity.providerId === 'google.com')) {
      throw new Error('登入結果未包含 Google 身分')
    }
    localStorage.setItem(previousKey, JSON.stringify({ domain, uid: signedIn.uid, method }))
    show(method + ' / ' + domain + '：Google 登入成功，UID 末四碼 ' + signedIn.uid.slice(-4))
  }

  useEffect(() => {
    let active = true
    const unsubscribe = onIdTokenChanged(auth, setUser)
    async function resume() {
      const pending = localStorage.getItem(googleRedirectKey)
      try {
        await auth.authStateReady()
        if (!active || !pending) return
        const result = await getRedirectResult(auth)
        if (!active) return
        if (!result) throw new Error('未收到 Google redirect 登入結果')
        complete('redirect', result.user)
      } catch (error) {
        if (active) show('redirect / ' + domain + '：' + String(error))
      } finally {
        if (active) {
          if (pending) localStorage.removeItem(googleRedirectKey)
          setReady(true)
        }
      }
    }
    void resume()
    return () => { active = false; unsubscribe() }
  }, [record])

  async function run(label: string, action: () => Promise<void>) {
    setBusy(true)
    try { await action() }
    catch (error) { show(label + ' / ' + domain + '：' + String(error)) }
    finally { setBusy(false) }
  }

  async function signIn(method: Method) {
    localStorage.removeItem(previousKey)
    const provider = new GoogleAuthProvider().setCustomParameters({ prompt: 'select_account' })
    if (method === 'popup') {
      complete(method, (await signInWithPopup(auth, provider)).user)
      return
    }
    localStorage.setItem(googleRedirectKey, '1')
    try { await signInWithRedirect(auth, provider) }
    finally { localStorage.removeItem(googleRedirectKey) }
  }

  function checkRestoredUser() {
    const raw = localStorage.getItem(previousKey)
    if (!raw) { show('尚無成功登入紀錄可比對'); return }
    const previous: { domain: string, uid: string, method: Method } = JSON.parse(raw)
    const matches = previous.domain === domain && previous.uid === user?.uid &&
      user.providerData.some(identity => identity.providerId === 'google.com')
    show(previous.method + ' / ' + domain + (matches
      ? '：目前為同一 Google 帳號，UID 末四碼 ' + user.uid.slice(-4)
      : '：目前的登入身分或網域與上次成功紀錄不符'))
  }

  const disabled = !ready || user === undefined || busy
  return <section>
    <p>第 11 項的 iPhone 匿名重測及 Google 連結完成後，再於主畫面 App 測本頁。</p>
    {user?.isAnonymous && <p>目前為匿名身分，請先完成第 11 項流程。</p>}
    <label htmlFor="test-auth-domain">authDomain</label>
    <select id="test-auth-domain" value={domain} disabled={disabled || Boolean(user)} onChange={event => {
      const selected = authDomains.find(candidate => candidate === event.target.value)
      if (selected) changeAuthDomain(selected)
    }}>{authDomains.map(candidate => <option key={candidate}>{candidate}</option>)}</select>
    <button disabled={disabled || Boolean(user)}
      onClick={() => void run('popup', () => signIn('popup'))}>Google 登入（popup）</button>
    <button disabled={disabled || Boolean(user)}
      onClick={() => void run('redirect', () => signIn('redirect'))}>Google 登入（redirect）</button>
    <button disabled={disabled} onClick={checkRestoredUser}>比對上次登入身分</button>
    {user && !user.isAnonymous &&
      <button disabled={disabled} onClick={() => void run('登出', () => signOut(auth))}>登出 Google</button>}
    <p role="status">{message}</p>
  </section>
}
