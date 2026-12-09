import { isStandalone } from './trips/invite'
import { PageDiagnostics } from './firebase/DiagnosticsPanel'
import { WriteNotices } from './firebase/WriteNotices'
import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { AccountActions, AccountFooter, AccountProfile, useAccount } from './Account'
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

const AccountStorage = lazy(() => import('./AccountStorage'))

function App() {
  const account = useAccount()
  const user = account.user ?? null
  const tripWorkspace = /^\/trips\/[\w-]{1,128}\/?$/.test(location.pathname)
  return <><Content account={account} />{user && !tripWorkspace && <WriteNotices uid={user.uid} />}</>
}
function Content({ account }: { account: ReturnType<typeof useAccount> }) {
  const user = account.user ?? null
  const path = location.pathname
  const trip = /^\/trips\/([\w-]{1,128})(\/settings)?\/?$/.exec(path)
  const incoming = path.startsWith('/join/') ? parseInvitation(path.slice(6)) : undefined
  if (path === '/map' || (path === '/' && location.hash.startsWith('#map='))) {
    return <div className="standalone-map"><Suspense fallback={<p>正在開啟地圖…</p>}><TravelMap /></Suspense><PageDiagnostics /></div>
  }
  if (trip && account.ready) return <TripScreen user={user} id={trip[1]} settings={!!trip[2]} restoreError={account.error} />
  return <main className="sheet settings-sheet">{(incoming || path !== '/' && path !== '/settings') && <ShellHeader />}
    {!account.ready ? <p role="status">正在確認登入身分…</p>
      : path === '/settings' ? <>{user ? <AccountProfile user={user} restoreError={account.error} /> :
        <><h1>帳號設定</h1><AccountActions user={null} restoreError={account.error} /></>}
        {user && <Suspense fallback={null}><AccountStorage key={user.uid} user={user} /></Suspense>}
        {user && <GroupCard><AccountActions user={user} part="sign-out" /></GroupCard>}
        <AccountFooter showDiagnosticSwitch={!!user} /></>
      : incoming ? <Join invitation={incoming} user={user} restoreError={account.error} />
      : path === '/' ? <TripList user={user} restoreError={account.error} />
      : <><h1>無法開啟連結</h1>{account.error && <WarningLine>{account.error}</WarningLine>}
        <p>請確認網址是否完整，或回到我的行程。</p></>}
    {account.ready && !user && (path === '/' || incoming) && <AccountFooter />}
    <PageDiagnostics />
  </main>
}

if (location.origin === 'https://travel-map-ba5ce.firebaseapp.com') {
  location.replace('https://travel-map-ba5ce.web.app' + location.pathname + location.search + location.hash)
} else {
  initFontSize()
  if (isStandalone()) document.documentElement.dataset.standalone = ''
  void navigator.storage?.persist?.().catch(() => {})
  const iosTab = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  createRoot(document.getElementById('root')!).render(iosTab && !isStandalone() ?
    <div className="install-layout">
      <aside className="install-hint">請將 GuideMap 加入主畫面。Safari 分頁的離線資料可能被清除。</aside>
      <div className="install-content"><App /></div>
    </div> : <App />)
}
