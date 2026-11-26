import { cacheRead, cacheWrite, normalizeQuery } from './search-support'

export type NominatimMatch = {
  place_id: number, display_name: string, lat: string, lon: string,
  addresstype?: string, address?: Record<string, string>
}

const prefix = 'spike-nominatim-v1:'
const clockKey = prefix + 'last-request'
const cache = new Map<string, NominatimMatch[]>()
const streetKeys = ['road', 'street', 'pedestrian', 'footway', 'path', 'cycleway', 'highway']

export function nominatimPrecision(result: NominatimMatch) {
  if (result.address?.house_number?.trim()) return '門牌'
  if (streetKeys.some(key => result.address?.[key]?.trim()) || streetKeys.includes(result.addresstype ?? '')) return '街道'
  return '區域'
}

export async function searchNominatim(input: string, signal: AbortSignal) {
  const query = normalizeQuery(input)
  const key = prefix + 'query:' + query.toLowerCase()
  const fromCache = () => cache.get(key) ?? cacheRead<NominatimMatch[]>(key)
  signal.throwIfAborted()
  if (!navigator.onLine) throw new Error('搜尋需要網路')
  const stored = fromCache()
  if (Array.isArray(stored)) return { matches: stored, source: '本機快取' }
  if (!navigator.locks) throw new Error('瀏覽器無法跨分頁節流，已停用 Nominatim 連線查詢')
  return navigator.locks.request(clockKey, { signal }, async () => {
    signal.throwIfAborted()
    const shared = fromCache()
    if (Array.isArray(shared)) return { matches: shared, source: '本機快取' }
    const lastStart = cacheRead<number>(clockKey) ?? 0
    const wait = lastStart + 1000 - Date.now()
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait))
    signal.throwIfAborted()
    if (!navigator.onLine) throw new Error('搜尋需要網路')
    // Require a shared timestamp before sending a request.
    localStorage.setItem(clockKey, JSON.stringify(Date.now()))
    const params = new URLSearchParams({ q: query, format: 'jsonv2', addressdetails: '1', limit: '5' })
    const response = await fetch('https://nominatim.openstreetmap.org/search?' + params, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      referrerPolicy: 'strict-origin-when-cross-origin'
    })
    if (!response.ok) throw new Error('CORS 可讀，HTTP ' + response.status)
    const matches: NominatimMatch[] = await response.json()
    if (!Array.isArray(matches)) throw new Error('Nominatim 回應格式不符')
    cache.set(key, matches)
    cacheWrite(key, matches)
    return { matches, source: 'Nominatim，CORS 可讀' }
  })
}
