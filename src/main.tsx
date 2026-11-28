import { Map } from 'maplibre-gl'
import { useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import 'maplibre-gl/dist/maplibre-gl.css'
import { buildStyle } from './map/style.ts'
import './app.css'
import { AccountActions, useAccount } from './Account'

const attribution = [
  '<a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a>',
  '<a href="https://openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a>',
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>',
].join(' · ')

function TravelMap() {
  const container = useRef<HTMLElement>(null)

  useEffect(() => {
    const element = container.current!
    const map = new Map({
      container: element,
      style: buildStyle(),
      center: [13.0440, 47.7995],
      zoom: 15,
      hash: 'map',
      attributionControl: { compact: false, customAttribution: attribution },
    })
    map.once('idle', () => element.setAttribute('aria-busy', 'false'))
    return () => map.remove()
  }, [])

  return <main ref={container} className="map" aria-label="旅遊地圖" aria-busy="true" />
}

function App() {
  const account = useAccount()
  if (location.pathname === '/map' || location.hash.startsWith('#map=')) return <TravelMap />
  const settings = location.pathname === '/settings'
  return <main className="sheet">
    <header><a href="/">旅遊地圖</a>{!settings && <a href="/settings">設定</a>}</header>
    <h1>{settings ? '帳號設定' : '我的行程'}</h1>
    {account.error && <p role="alert">{account.error}</p>}
    {!account.ready ? <p role="status">正在確認登入身分…</p> : <>
      {account.user && <p>{account.user.isAnonymous ? '邀請碼身分' : account.user.displayName ?? 'Google 帳號'}</p>}
      {(settings || !account.user) && <AccountActions user={account.user ?? null} />}
      {!settings && <a className="action" href="/map">開啟地圖</a>}
    </>}
  </main>
}

createRoot(document.getElementById('root')!).render(<App />)
