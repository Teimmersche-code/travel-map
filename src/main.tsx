import { ReloadNotice, lazyScreen } from './ui/lazy-screen'
import { initAppUpdates } from './app-update'
import { isAppleMobile, isStandalone } from './trips/invite'
import { terminate } from 'firebase/firestore'
import { WriteNotices } from './firebase/WriteNotices'
import { Suspense, useState, useSyncExternalStore } from 'react'
import type { User } from 'firebase/auth'
import { createRoot } from 'react-dom/client'
import { AccountActions, AccountFooter, AccountProfile, useAccount } from './Account'
import { databaseStartup, db } from './firebase/client'
import { recordEvent } from './firebase/diagnostics'
import { currentUrl, initNavigation, leavePage, subscribeNavigation } from './navigation'
import AccountMaps from './offline/AccountMaps'
import { Join } from './trips/Join'
import { parseInvitation } from './trips/invite'
import { TripList } from './trips/TripList'
import { TravelMap, TripScreen } from './trips/TripScreen'
import { ShellHeader } from './trips/ui'
import { initFontSize } from './ui/font-size'
import { GroupCard, WarningLine } from './ui/controls'
import './app.css'
import './trips/workspace.css'
import './trips/settings.css'

const AccountStorage = lazyScreen(() => import('./AccountStorage'), '無法讀取裝置儲存資訊。')
function AccountSettings({ user, restoreError }: { user: User; restoreError?: string }) {
  const [maps, setMaps] = useState(false)
  if (maps) return <AccountMaps user={user} close={() => setMaps(false)} />
  return <>
    <AccountProfile user={user} restoreError={restoreError} />
    <Suspense fallback={null}><AccountStorage user={user} openMaps={() => setMaps(true)} /></Suspense>
    <GroupCard><AccountActions user={user} part="sign-out" /></GroupCard>
    <AccountFooter showDiagnosticSwitch />
  </>
}

function App() {
  const account = useAccount()
  const user = account.user ?? null
  const url = new URL(useSyncExternalStore(subscribeNavigation, currentUrl))
  const tripWorkspace = /^\/trips\/[\w-]{1,128}\/?$/.test(url.pathname)
  const stalled = useSyncExternalStore(databaseStartup.subscribe, databaseStartup.getStalled)
  return <>
    <ReloadNotice />
    {stalled && <div className="database-warning"><WarningLine>本機資料庫沒有回應，請關閉 App 並將裝置重新開機後再打開。</WarningLine></div>}
    <Content account={account} url={url} />
    {user && !tripWorkspace && <WriteNotices uid={user.uid} />}
  </>
}
function Content({ account, url }: { account: ReturnType<typeof useAccount>; url: URL }) {
  const user = account.user ?? null
  const path = url.pathname
  const trip = /^\/trips\/([\w-]{1,128})(\/settings)?\/?$/.exec(path)
  const incoming = path.startsWith('/join/') ? parseInvitation(path.slice(6)) : undefined
  if (path === '/map' || (path === '/' && url.hash.startsWith('#map='))) {
    return <div className="standalone-map"><Suspense fallback={<p>正在開啟地圖…</p>}><TravelMap /></Suspense></div>
  }
  if (trip && account.ready) return <TripScreen key={trip[1]} user={user} id={trip[1]} settings={!!trip[2]} restoreError={account.error} />
  return <main key={path} className="sheet settings-sheet">{(incoming || path !== '/' && path !== '/settings') && <ShellHeader />}
    {!account.ready ? <p role="status">正在確認登入身分…</p>
      : path === '/settings' ? user ? <AccountSettings key={user.uid} user={user} restoreError={account.error} /> :
        <><h1>帳號設定</h1><AccountActions user={null} restoreError={account.error} /><AccountFooter /></>
      : incoming ? <Join key={path} invitation={incoming} user={user} restoreError={account.error} />
      : path === '/' ? <TripList user={user} restoreError={account.error} />
      : <><h1>無法開啟連結</h1>{account.error && <WarningLine>{account.error}</WarningLine>}
        <p>請確認網址是否完整，或回到我的行程。</p></>}
    {account.ready && !user && (path === '/' || incoming) && <AccountFooter />}
  </main>
}

initNavigation(() => terminate(db), recordEvent)
if (location.origin === 'https://travel-map-ba5ce.firebaseapp.com') {
  void leavePage('https://travel-map-ba5ce.web.app' + location.pathname + location.search + location.hash, { replace: true })
} else {
  initAppUpdates()
  initFontSize()
  if (isStandalone()) document.documentElement.dataset.standalone = ''
  void navigator.storage?.persist?.().catch(() => {})
  const iosTab = isAppleMobile(navigator.userAgent, navigator.maxTouchPoints)
  createRoot(document.getElementById('root')!).render(iosTab && !isStandalone() ?
    <div className="install-layout">
      <aside className="install-hint">請將 GuideMap 加入主畫面。Safari 分頁的離線資料可能被清除。</aside>
      <div className="install-content"><App /></div>
    </div> : <App />)
}
