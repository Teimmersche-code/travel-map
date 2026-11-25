import { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { initializeApp } from 'firebase/app'
import { indexedDBLocalPersistence, initializeAuth, onAuthStateChanged } from 'firebase/auth'
import { Comparison } from './comparison'
import { OfflineMap } from './offline-map'
import { firebaseConfig } from './firebase-config'
import './spike.css'

const items = ['iPhone 離線底圖', '主畫面 Google 登入', 'Firestore 離線快取', 'Planetiler 線上與離線比對', 'Transitous 路線', 'Nominatim 定位', '照片處理', 'App Check', 'Google Maps 短網址', 'Photon 打字建議', '邀請碼加入']
const auth = initializeAuth(initializeApp(firebaseConfig), { persistence: indexedDBLocalPersistence })
const device = navigator as Navigator & { standalone?: boolean }
const ios = navigator.userAgent.match(/(?:iPhone OS|CPU OS) ([\d_]+)/)?.[1].replaceAll('_', '.') ?? '未辨識'
const standalone = matchMedia('(display-mode: standalone)')
function displayMode() {
  return 'navigator.standalone=' + String(device.standalone) + '，display-mode: standalone=' + standalone.matches
}

function Environment() {
  const [identity, setIdentity] = useState('讀取中')
  const [storage, setStorage] = useState('讀取中')
  const [connected, setConnected] = useState(navigator.onLine)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, user => setIdentity(user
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
  return <dl>{Object.entries({
    '瀏覽器': navigator.userAgent, 'iOS': ios, '主畫面模式': displayMode(), '網路': connected ? '在線' : '離線',
    '登入 UID / provider': identity, '裝置儲存': storage, 'authDomain': auth.app.options.authDomain
  }).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
}

function TestPage({ id }: { id: number }) {
  const [results, setResults] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [copied, setCopied] = useState('')
  const record = useCallback((message: string) => setResults(previous =>
    previous.includes(message) ? previous : [...previous, message]), [])
  const report = ['第 ' + id + ' 項　' + items[id - 1], new Date().toISOString(),
    'iOS ' + ios, displayMode(), ...results, note].filter(Boolean).join('\n')
  return <article>
    <a href="#">回到測試首頁</a><h2>{id}. {items[id - 1]}</h2>
    {id === 1 ? <OfflineMap record={record}/> :
      id === 4 ? <Comparison record={record}/> : <p>依驗證順序，這一項尚未開放測試。</p>}
    <label>觀察紀錄<textarea value={note} onChange={e => setNote(e.target.value)} placeholder="例如地圖上的街名、水域、國界兩側差異"/></label>
    <pre>{report}</pre>
    <button onClick={async () => {
      try { await navigator.clipboard.writeText(report); setCopied('已複製') }
      catch { setCopied('無法寫入剪貼簿，請選取上方文字複製。') }
    }}>複製結果</button> <span role="status">{copied}</span>
  </article>
}

function App() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const changed = () => setHash(location.hash)
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [])
  const id = Number(hash.match(/^#test-(\d+)$/)?.[1])
  return <main>
    <h1>旅遊地圖技術驗證</h1><Environment/>
    {id >= 1 && id <= items.length ? <TestPage key={id} id={id}/> :
      <nav aria-label="驗證項目"><ol>{items.map((name, index) => <li key={name}><a href={'#test-' + (index + 1)}>{name}</a></li>)}</ol></nav>}
    <footer>
      底圖 <a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://openmaptiles.org/">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a><br/>
      <a href="https://transitous.org/sources/">Transitous 資料來源</a> · <a href="https://github.com/Teimmersche-code/travel-map">專案與聯絡方式</a>
    </footer>
  </main>
}

createRoot(document.getElementById('root')!).render(<App/>)
