import { useEffect, useRef, useState, type FormEvent } from 'react'
import { distanceMeters, fullMapsUrl, parseMapsPlace, parseMapsQuery, shortMapsUrl, type Coordinates } from './google-maps'
import { nominatimPrecision, searchNominatim } from './nominatim-search'
import { cacheRead, cacheWrite, describeRequestError, useOnline } from './search-support'

const workerKey = 'spike.shortlink.worker'
const historyKey = 'spike.shortlink.history'
const safariHint = 'Safari 繞路：Google Maps App 分享 →「以 Safari 開啟」→ 在網頁版再分享含 !3d!4d 的完整網址。'

type Lookup = {
  path: '完整網址' | 'q 座標' | '地址定位' | '全文搜尋' | '失敗'
  url?: string
  name?: string
  address?: string
  point?: Coordinates
  precision?: string
  attempts: string[]
  detail?: string
  comparison?: { point: Coordinates, meters: number }
}

function coordinateText(point?: Coordinates) {
  return point ? point.lat + ', ' + point.lng : '—'
}

function formatLookup(result: Lookup) {
  const comparison = result.comparison
  return [
    '處理路徑：' + result.path, '名稱：' + (result.name || '—'), '取出的地址：' + (result.address || '—'),
    ...result.attempts, '座標：' + coordinateText(result.point), '精度：' + (result.precision ?? '—'),
    result.detail, comparison && 'Google 座標比對：' + coordinateText(comparison.point) + '，距離 ' + comparison.meters + ' 公尺'
  ].filter(Boolean).join('｜')
}

function workerEndpoint(value: string) {
  try {
    const url = new URL(value)
    if (url.username || url.password || url.search || url.hash ||
      !['/', '/resolve'].includes(url.pathname)) return
    const production = url.protocol === 'https:' && !url.port &&
      /^travel-map-shortlink\.[a-z0-9-]+\.workers\.dev$/.test(url.hostname)
    const local = url.protocol === 'http:' && url.port === '8787' &&
      ['localhost', '127.0.0.1'].includes(url.hostname)
    if (production || local) return new URL('/resolve', url)
  } catch { /* Leave an invalid endpoint unset. */ }
}

export function ShortlinkTest({ onResultsChange, onClear }: {
  onResultsChange: (results: string[]) => void, onClear: () => void
}) {
  const [input, setInput] = useState('')
  const [worker, setWorker] = useState(() => cacheRead<string>(workerKey) ?? '')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [history, setHistory] = useState(() => cacheRead<Lookup[]>(historyKey) ?? [])
  const [storageError, setStorageError] = useState('')
  const [googleInput, setGoogleInput] = useState('')
  const [googleStatus, setGoogleStatus] = useState('')
  const request = useRef<AbortController>(null)
  const online = useOnline()
  const result = history.at(-1)
  const comparisonIndex = history.reduce((last, lookup, index) => lookup.point ? index : last, -1)
  const comparisonTarget = history[comparisonIndex]
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => onResultsChange(history.map(formatLookup)), [history, onResultsChange])

  function save(next: Lookup[]) {
    setHistory(next)
    try {
      if (next.length) localStorage.setItem(historyKey, JSON.stringify(next))
      else localStorage.removeItem(historyKey)
      setStorageError('')
    } catch {
      setStorageError('無法更新本機紀錄，請先複製結果。')
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    const lookup: Lookup = { path: '失敗', attempts: [] }
    setStatus('')
    setGoogleInput('')
    setGoogleStatus('')
    setBusy(true)
    try {
      const value = input.trim()
      const short = shortMapsUrl(value)
      let url = fullMapsUrl(value)
      if (short) {
        if (!online) throw new Error('展開短網址需要連線。')
        const endpoint = workerEndpoint(worker.trim())
        if (!endpoint) throw new Error('請填寫已部署的 travel-map-shortlink Worker 網址。')
        cacheWrite(workerKey, endpoint.origin)
        endpoint.searchParams.set('url', short.href)
        setStatus('展開短網址中…')
        const response = await fetch(endpoint, {
          credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(12000)])
        })
        if (!response.ok) throw new Error('Worker 回傳 HTTP ' + response.status)
        url = fullMapsUrl((await response.text()).trim())
      }
      if (!url) throw new Error('無法辨識 Google Maps 網址。')
      lookup.url = url.href
      const place = parseMapsPlace(url.href)
      if (place) {
        lookup.path = '完整網址'
        lookup.name = place.name
        lookup.point = place
        lookup.precision = place.precision === 'place' ? '地點座標' : '地圖中心座標（精度較低）'
        return
      }
      const query = parseMapsQuery(url)
      if (!query) throw new Error('沒有可解析的座標或搜尋文字。')
      if (query.kind === 'coordinates') {
        lookup.path = 'q 座標'
        lookup.point = query
        lookup.precision = 'Google Maps 網址提供的座標'
        return
      }
      lookup.name = query.name
      lookup.address = query.address
      if (!online) throw new Error('搜尋需要網路。')
      const searches = [
        { path: '地址定位', value: query.address }, { path: '全文搜尋', value: query.query }
      ] as const
      for (const { path, value } of searches) {
        if (!value) continue
        setStatus(path + '中…')
        let outcome: string
        try {
          const { matches, source } = await searchNominatim(value, signal)
          const match = matches.find(entry => entry.lat?.trim() && entry.lon?.trim() &&
            Math.abs(Number(entry.lat)) <= 90 && Math.abs(Number(entry.lon)) <= 180)
          outcome = source + '，' + (match ? '有結果' : '查無結果')
          if (match) {
            lookup.path = path
            lookup.point = { lat: Number(match.lat), lng: Number(match.lon) }
            lookup.precision = nominatimPrecision(match)
          }
        } catch (error) {
          signal.throwIfAborted()
          outcome = describeRequestError(error)
        }
        lookup.attempts.push(path + '查詢「' + value + '」：' + outcome)
        if (lookup.point) return
      }
      lookup.detail = '找不到「' + query.query + '」。'
    } catch (error) {
      lookup.detail = describeRequestError(error)
    } finally {
      request.current = null
      if (!signal.aborted) {
        save([...history, lookup])
        setStatus('')
        setBusy(false)
      }
    }
  }

  function compare(event: FormEvent) {
    event.preventDefault()
    if (busy || !comparisonTarget?.point) return
    const google = parseMapsPlace(googleInput.trim())
    if (google?.precision !== 'place') {
      setGoogleStatus('請貼上同一地點含 !3d!4d 的完整 Google Maps 網址。')
      return
    }
    const point = { lat: google.lat, lng: google.lng }
    const meters = Math.round(distanceMeters(comparisonTarget.point, point))
    save(history.map((lookup, index) => index === comparisonIndex ? { ...lookup, comparison: { point, meters } } : lookup))
    setGoogleStatus('')
  }

  return <section>
    <p>請用公開地標的 Google Maps 網址測試。名稱及地址可能送至 Nominatim。<a href="https://operations.osmfoundation.org/policies/nominatim/">Nominatim 使用政策</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a></p>
    <form onSubmit={submit}>
      <label>短網址 Worker 網址 <input type="url" inputMode="url" value={worker}
        placeholder="https://travel-map-shortlink.…workers.dev" autoComplete="off"
        onChange={event => setWorker(event.target.value)}/></label>
      <label>Google Maps 網址 <input type="url" inputMode="url" value={input} required
        maxLength={8192} autoComplete="off" onChange={event => setInput(event.target.value)}/></label>
      <button type="submit" disabled={busy}>解析網址</button>
    </form>
    <p role="status">{status}</p>
    {result && <>
      <dl>
        <div><dt>處理路徑</dt><dd>{result.path}</dd></div>
        {result.url && <div><dt>完整網址</dt><dd>{result.url}</dd></div>}
        <div><dt>預填名稱</dt><dd>{result.name || '—'}</dd></div>
        <div><dt>取出的地址</dt><dd>{result.address || '—'}</dd></div>
        <div><dt>座標</dt><dd>{coordinateText(result.point)}</dd></div>
        <div><dt>精度</dt><dd>{result.precision ?? '—'}</dd></div>
      </dl>
      {result.attempts.length > 0 && <ul>{result.attempts.map(attempt => <li key={attempt}>{attempt}</li>)}</ul>}
      {(result.path === '地址定位' || result.path === '全文搜尋') &&
        (result.precision !== '門牌' || result.path === '地址定位') &&
        <p>位置可能有偏差，請用 Google 座標比對。</p>}
      {result.path === '失敗' && <p role="alert">{result.detail} {safariHint}</p>}
    </>}
    <form onSubmit={compare}>
      <h3>Google 座標比對</h3>
      <p>{comparisonTarget
        ? '上一次成功定位：' + (comparisonTarget.name || coordinateText(comparisonTarget.point))
        : '請先成功定位一筆，再貼上同一地點的完整網址。'}</p>
      <label>含 !3d!4d 的完整網址 <input type="url" inputMode="url" value={googleInput} required
        maxLength={8192} autoComplete="off" onChange={event => setGoogleInput(event.target.value)}/></label>
      <button disabled={busy || !comparisonTarget} type="submit">比對距離</button>
      <p role="status">{googleStatus || (comparisonTarget?.comparison &&
        'Google 座標 ' + coordinateText(comparisonTarget.comparison.point) + '，距離 ' +
        comparisonTarget.comparison.meters + ' 公尺')}</p>
    </form>
    <button disabled={busy} onClick={() => {
      save([])
      setStatus('')
      setGoogleInput('')
      setGoogleStatus('')
      onClear()
    }}>清除紀錄</button>
    {storageError && <p role="alert">{storageError}</p>}
  </section>
}
