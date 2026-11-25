import { useEffect, useRef, useState } from 'react'
import { cacheRead, cacheWrite, describeRequestError, normalizeQuery, useOnline } from './search-support'

type Match = {
  place_id: number, display_name: string, lat: string, lon: string,
  addresstype?: string, type?: string, address?: Record<string, string>
}
const prefix = 'spike-nominatim-v1:'
const clockKey = prefix + 'last-request'
const cache = new Map<string, Match[]>()
let lastStarted = 0
let queue = Promise.resolve()

const streetKeys = ['road', 'street', 'pedestrian', 'footway', 'path', 'cycleway', 'highway']
function precision(result: Match) {
  if (result.address?.house_number?.trim()) return '門牌'
  if (streetKeys.some(key => result.address?.[key]?.trim()) || streetKeys.includes(result.addresstype ?? '')) return '街道'
  return '區域'
}

function search(query: string, signal: AbortSignal) {
  const key = prefix + 'query:' + query.toLowerCase()
  const run = async () => {
    signal.throwIfAborted()
    const stored = cache.get(key) ?? cacheRead<Match[]>(key)
    if (Array.isArray(stored)) return { matches: stored, source: '本機快取' }
    const sharedStart = cacheRead<number>(clockKey) ?? 0
    const wait = Math.max(lastStarted, sharedStart) + 1000 - Date.now()
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait))
    signal.throwIfAborted()
    if (!navigator.onLine) throw new Error('搜尋需要網路')
    lastStarted = Date.now()
    cacheWrite(clockKey, lastStarted)
    const params = new URLSearchParams({ q: query, format: 'jsonv2', addressdetails: '1', limit: '5' })
    const response = await fetch('https://nominatim.openstreetmap.org/search?' + params, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      referrerPolicy: 'strict-origin-when-cross-origin'
    })
    if (!response.ok) throw new Error('CORS 可讀，HTTP ' + response.status)
    const matches: Match[] = await response.json()
    if (!Array.isArray(matches)) throw new Error('Nominatim 回應格式不符')
    cache.set(key, matches)
    cacheWrite(key, matches)
    return { matches, source: 'Nominatim，CORS 可讀' }
  }
  const next = queue.then(async () => navigator.locks ? await navigator.locks.request(clockKey, { signal }, run) : await run())
  queue = next.then(() => {}, () => {})
  return next
}

export function NominatimTest({ record }: { record: (message: string) => void }) {
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<Match[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController>(null)
  const online = useOnline()
  useEffect(() => () => request.current?.abort(), [])

  async function submit() {
    const value = normalizeQuery(query)
    if (!value || request.current || !navigator.onLine) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setMatches([])
    setMessage('搜尋中')
    try {
      const { matches, source } = await search(value, controller.signal)
      if (controller.signal.aborted) return
      setMatches(matches)
      setMessage(source + '，' + (matches.length ? matches.length + ' 筆結果' : '查無結果'))
      record(value + '：' + source + '，' + (matches.length
        ? matches.map(result => precision(result) + ' ' + result.display_name).join('；') : '查無結果'))
    } catch (error) {
      if (controller.signal.aborted) return
      const detail = describeRequestError(error)
      setMessage(detail)
      record(value + '：' + detail)
    } finally {
      request.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return <section>
    <p>本項由擁有者在單一裝置測試公開地標與地址。<a href="https://operations.osmfoundation.org/policies/nominatim/">Nominatim 使用政策</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a></p>
    <form onSubmit={event => { event.preventDefault(); void submit() }}>
      <label>公開地標或地址 <input maxLength={200} value={query} onChange={event => setQuery(event.target.value)}/></label>
      <button disabled={!online || busy || !normalizeQuery(query)}>搜尋</button>
    </form>
    <p role="status">{online ? message : '搜尋需要網路。'}</p>
    <ol>{matches.map(result => <li key={result.place_id}>
      <strong>{precision(result)}</strong>　{result.display_name}<br/>{result.lat}, {result.lon}
    </li>)}</ol>
  </section>
}
