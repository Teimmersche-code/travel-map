import { useEffect, useRef, useState } from 'react'
import { describeRequestError, normalizeQuery, useOnline } from './search-support'
import { nominatimPrecision, searchNominatim, type NominatimMatch } from './nominatim-search'

export function NominatimTest({ record }: { record: (message: string) => void }) {
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<NominatimMatch[]>([])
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
      const { matches, source } = await searchNominatim(value, controller.signal)
      if (controller.signal.aborted) return
      setMatches(matches)
      setMessage(source + '，' + (matches.length ? matches.length + ' 筆結果' : '查無結果'))
      record(value + '：' + source + '，' + (matches.length
        ? matches.map(result => nominatimPrecision(result) + ' ' + result.display_name).join('；') : '查無結果'))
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
      <strong>{nominatimPrecision(result)}</strong>　{result.display_name}<br/>{result.lat}, {result.lon}
    </li>)}</ol>
  </section>
}
