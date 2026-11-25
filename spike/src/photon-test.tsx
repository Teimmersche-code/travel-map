import { useEffect, useRef, useState } from 'react'
import { salzburg } from './basemap'
import { PublicMap, type Point, type View } from './public-map'
import { cacheRead, cacheWrite, describeRequestError, normalizeQuery, useOnline } from './search-support'

type Suggestion = {
  geometry: { coordinates: Point }
  properties: { name?: string, street?: string, city?: string, state?: string, country?: string }
}
function label(item: Suggestion) {
  const props = item.properties
  return [props.name, props.street, props.city ?? props.state, props.country].filter(Boolean).join('，') || '未命名地點'
}
const cache = new Map<string, Suggestion[]>()

export function PhotonTest({ record }: { record: (message: string) => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Suggestion[]>([])
  const [message, setMessage] = useState('')
  const [point, setPoint] = useState<Point>()
  const view = useRef<View>({ center: salzburg, zoom: 12 })
  const inFlight = useRef<Promise<void>>(null)
  const online = useOnline()
  useEffect(() => {
    const value = normalizeQuery(query)
    setResults([])
    setMessage('')
    if (!online || [...value].length < 3) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      await inFlight.current
      if (controller.signal.aborted) return
      const [lon, lat] = view.current.center.map(n => n.toFixed(4))
      const zoom = String(Math.max(1, Math.round(view.current.zoom)))
      const key = 'spike-photon-v1:' + JSON.stringify([value.toLowerCase(), lon, lat, zoom])
      const run = async () => {
        try {
          const stored = cache.get(key) ?? cacheRead<Suggestion[]>(key)
          let found: Suggestion[]
          let source: string
          if (Array.isArray(stored)) {
            found = stored
            source = '本機快取'
          } else {
            setMessage('讀取打字建議')
            const params = new URLSearchParams({ q: value, lon, lat, zoom, limit: '5' })
            const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12000)])
            const response = await fetch('https://photon.komoot.io/api/?' + params, { signal })
            if (!response.ok) throw new Error('CORS 可讀，HTTP ' + response.status)
            const { features } = await response.json() as { features?: Suggestion[] }
            if (!Array.isArray(features)) throw new Error('Photon 回應格式不符')
            found = features
            source = 'Photon，CORS 可讀'
            cache.set(key, found)
            cacheWrite(key, found)
          }
          if (controller.signal.aborted) return
          setResults(found)
          setMessage(source + '，' + found.length + ' 筆建議')
          record(value + '（中心 ' + lat + ', ' + lon + '；縮放 ' + zoom + '）：' + source + '，' +
            (found.length ? found.map(label).join('；') : '無建議'))
        } catch (error) {
          if (controller.signal.aborted) return
          const detail = describeRequestError(error)
          setMessage(detail)
          record(value + '：' + detail)
        }
      }
      inFlight.current = run()
      await inFlight.current
    }, 300)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [online, query, record])

  return <section>
    <label>地標部分名稱 <input maxLength={100} disabled={!online} value={query} onChange={event => setQuery(event.target.value)}/></label>
    <p>先移動地圖到要查的區域，再輸入至少 3 個字元。</p>
    <p role="status">{online ? message : '搜尋需要網路。'}</p>
    <ul>{results.map((item, index) => <li key={index}>
      <button onClick={() => setPoint(item.geometry.coordinates)}>{label(item)}</button>
    </li>)}</ul>
    {online && <PublicMap point={point} onView={value => { view.current = value }}/>}
  </section>
}
