import { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { onIdTokenChanged } from 'firebase/auth'
import { Comparison } from './comparison'
import { OfflineMap } from './offline-map'
import { GoogleAuthTest, googleRedirectKey } from './google-auth-test'
import { FirestoreCacheTest } from './firestore-cache-test'
import { PhotoTest } from './photo-test'
import { InviteTest } from './invite-test'
import { TransitTest } from './transit-test'
import { NominatimTest } from './nominatim-test'
import { ShortlinkTest } from './shortlink-test'
import { PhotonTest } from './photon-test'
import { parseInviteCode, type InviteCode } from './invite-code'
import { auth } from './firebase-client'
import { cacheRead, cacheWrite } from './search-support'
import './spike.css'

const items = ['iPhone 離線底圖', '主畫面 Google 登入', 'Firestore 離線快取', 'Planetiler 線上與離線比對', 'Transitous 路線', 'Nominatim 定位', '照片處理', 'App Check', 'Google Maps 短網址', 'Photon 打字建議', '邀請碼加入']
const device = navigator as Navigator & { standalone?: boolean }
const ua = navigator.userAgent
const uaOs = ua.match(/\b(?:CPU (?:iPhone )?OS|iPhone OS) (\d+(?:[_.]\d+)*)/)?.[1].replaceAll('_', '.') ?? '未提供'
const safariVersion = ua.match(/\bVersion\/(\d+(?:\.\d+)*)\b/)?.[1] ?? '未提供'
const actualIosLabel = '實際 iOS 版本（設定 → 一般 → 關於本機）'
const standalone = matchMedia('(display-mode: standalone)')
function displayMode() {
  return 'navigator.standalone=' + String(device.standalone) + '，display-mode: standalone=' + standalone.matches
}

function Environment() {
  const [identity, setIdentity] = useState('讀取中')
  const [storage, setStorage] = useState('讀取中')
  const [connected, setConnected] = useState(navigator.onLine)
  useEffect(() => {
    const unsubscribe = onIdTokenChanged(auth, user => setIdentity(user
      ? user.uid + ' / ' + (user.isAnonymous ? 'anonymous' : user.providerData.map(data => data.providerId).join(', '))
      : '未登入'), error => setIdentity(error.message))
    const update = () => setConnected(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    async function refresh() {
      const estimate = await navigator.storage?.estimate?.()
      const persisted = await navigator.storage?.persisted?.()
      setStorage('使用 ' + (estimate?.usage ?? '未知') + ' / 配額 ' + (estimate?.quota ?? '未知') + ' bytes，持久化 ' + (persisted ?? '未知'))
    }
    refresh().catch(error => setStorage(String(error)))
    return () => { unsubscribe(); window.removeEventListener('online', update); window.removeEventListener('offline', update) }
  }, [])
  return <>
    <dl>{Object.entries({
      '瀏覽器 UA': ua, 'UA 推得的 OS 版本': uaOs, 'Safari Version（UA）': safariVersion,
      '主畫面模式': displayMode(), '網路': connected ? '在線' : '離線',
      '登入 UID / provider': identity, '裝置儲存': storage, 'authDomain': auth.app.options.authDomain
    }).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
    <p>UA 版本可能不準。請依 iPhone 設定中的資料填寫實際版本。</p>
  </>
}

function TestPage({ id, incoming }: { id: number, incoming?: InviteCode }) {
  const [results, setResults] = useState<string[]>([])
  const savedReportKey = id === 9 ? 'spike.shortlink.report' : undefined
  const [actualIos, setActualIos] = useState(() =>
    savedReportKey ? cacheRead<{ actualIos: string }>(savedReportKey)?.actualIos ?? '' : '')
  const [note, setNote] = useState(() =>
    savedReportKey ? cacheRead<{ note: string }>(savedReportKey)?.note ?? '' : '')
  const [copied, setCopied] = useState('')
  const record = useCallback((message: string) => setResults(previous =>
    previous.includes(message) ? previous : [...previous, message]), [])
  function updateNotes(version: string, observation: string) {
    setActualIos(version)
    setNote(observation)
    if (savedReportKey) cacheWrite(savedReportKey, { actualIos: version, note: observation })
  }
  const report = ['第 ' + id + ' 項　' + items[id - 1], new Date().toISOString(),
    actualIosLabel + '：' + (actualIos.trim() || '＿＿＿＿'),
    'UA 推得的 OS 版本：' + uaOs, 'Safari Version（UA）：' + safariVersion,
    'UA 版本可能不準', displayMode(), ...results, note].filter(Boolean).join('\n')
  return <article>
    <a href={incoming ? '/' + location.search : '#'}>回到測試首頁</a><h2>{id}. {items[id - 1]}</h2>
    {id === 1 ? <OfflineMap record={record}/> :
      id === 2 ? <GoogleAuthTest record={record}/> :
      id === 3 ? <FirestoreCacheTest record={record}/> :
      id === 4 ? <Comparison record={record}/> :
      id === 5 ? <TransitTest record={record}/> :
      id === 6 ? <NominatimTest record={record}/> :
      id === 7 ? <PhotoTest record={record}/> :
      id === 9 ? <ShortlinkTest onResultsChange={setResults} onClear={() => {
        updateNotes('', '')
        setCopied('')
      }}/> :
      id === 10 ? <PhotonTest record={record}/> :
      id === 11 ? <InviteTest record={record} incoming={incoming} standalone={device.standalone === true}/> :
      <p>依驗證順序，這一項尚未開放測試。</p>}
    <label>{actualIosLabel}<input value={actualIos} maxLength={40} autoComplete="off"
      onChange={event => updateNotes(event.target.value, note)}/></label>
    <label>觀察紀錄<textarea value={note} onChange={e => updateNotes(actualIos, e.target.value)} placeholder="例如地圖上的街名、水域、國界兩側差異"/></label>
    <pre>{report}</pre>
    <button onClick={async () => {
      try { await navigator.clipboard.writeText(report); setCopied('已複製') }
      catch { setCopied('無法寫入剪貼簿，請選取上方文字複製。') }
    }}>複製結果</button> <span role="status">{copied}</span>
  </article>
}

function App() {
  const [hash, setHash] = useState(() => location.hash ||
    (localStorage.getItem(googleRedirectKey) ? '#test-2' : ''))
  useEffect(() => {
    const changed = () => setHash(location.hash)
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [])
  const inviteRoute = location.pathname.startsWith('/join/')
  const incoming = inviteRoute ? parseInviteCode(location.href) : undefined
  const id = inviteRoute ? 11 : Number(hash.match(/^#test-(\d+)$/)?.[1])
  return <main>
    <h1>旅遊地圖技術驗證</h1><Environment/>
    {inviteRoute && !incoming ? <p role="alert">邀請連結格式無效。<a href={'/' + location.search}>回到測試首頁</a></p> :
    id >= 1 && id <= items.length ? <TestPage key={id} id={id} incoming={incoming}/> :
      <nav aria-label="驗證項目"><ol>{items.map((name, index) => <li key={name}><a href={'#test-' + (index + 1)}>{name}</a></li>)}</ol></nav>}
    <footer>
      底圖 <a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://openmaptiles.org/">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a><br/>
      <a href="https://transitous.org/sources/">Transitous 資料來源</a> · <a href="https://github.com/Teimmersche-code/travel-map">專案與聯絡方式</a>
    </footer>
  </main>
}

createRoot(document.getElementById('root')!).render(<App/>)
