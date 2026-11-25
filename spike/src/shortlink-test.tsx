import { useState, type FormEvent } from 'react'
import { fullMapsUrl, parseMapsPlace, shortMapsUrl } from './google-maps'
import { cacheRead, cacheWrite, describeRequestError, useOnline } from './search-support'

const workerKey = 'spike.shortlink.worker'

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

export function ShortlinkTest({ record }: { record: (message: string) => void }) {
  const [input, setInput] = useState('')
  const [worker, setWorker] = useState(() => cacheRead<string>(workerKey) ?? '')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [result, setResult] = useState<{ url: string; place: ReturnType<typeof parseMapsPlace> }>()
  const online = useOnline()

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setResult(undefined)
    setStatus('')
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
        const response = await fetch(endpoint, { credentials: 'omit', signal: AbortSignal.timeout(12000) })
        if (!response.ok) throw new Error('Worker 回傳 HTTP ' + response.status)
        url = fullMapsUrl((await response.text()).trim())
      }
      if (!url) throw new Error('無法辨識 Google Maps 網址。')
      const place = parseMapsPlace(url.href)
      const precision = place?.precision === 'place' ? '地點座標' :
        place?.precision === 'center' ? '地圖中心座標（精度較低）' : '沒有可解析的座標'
      setResult({ url: url.href, place })
      setStatus(precision)
      record((short ? '短網址展開' : '完整網址解析') + '｜' +
        (place ? [place.name || '未提供名稱', place.lat, place.lng, precision].join(' · ') : precision))
    } catch (error) {
      const message = describeRequestError(error)
      setStatus(message)
      record('網址解析失敗｜' + message)
    } finally {
      setBusy(false)
    }
  }

  return <section>
    <p>請用公開地標的 Google Maps 網址測試。短網址由 Worker 展開，完整網址可在本機解析。</p>
    <form onSubmit={submit}>
      <label>短網址 Worker 網址 <input type="url" inputMode="url" value={worker}
        placeholder="https://travel-map-shortlink.…workers.dev" autoComplete="off"
        onChange={event => setWorker(event.target.value)}/></label>
      <label>Google Maps 網址 <input type="url" inputMode="url" value={input} required
        maxLength={8192} autoComplete="off" onChange={event => setInput(event.target.value)}/></label>
      <button type="submit" disabled={busy}>解析網址</button>
    </form>
    <p role="status">{status}</p>
    {result && <dl>
      <div><dt>完整網址</dt><dd>{result.url}</dd></div>
      {result.place && <>
        <div><dt>地點名稱</dt><dd>{result.place.name || '未提供'}</dd></div>
        <div><dt>緯度與經度</dt><dd>{result.place.lat}, {result.place.lng}</dd></div>
      </>}
    </dl>}
  </section>
}
