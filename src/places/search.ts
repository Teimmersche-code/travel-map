import { distanceMeters, fullMapsUrl, parseMapsPlace, parseMapsQuery, shortMapsUrl, withoutCountry,
  type Coordinates } from './google-maps.ts'

const worker = 'https://travel-map-shortlink.viatharos.workers.dev'
const geocoderOptions = { 'accept-language': 'de,en', namedetails: '1', addressdetails: '1' }
export const safariHint = '請在 Google Maps App 分享後選「以 Safari 開啟」，再從網頁版複製完整網址。'
export const offlineHint = '此功能需要網路'
export type MapView = Coordinates & { zoom: number, bounds?: [number, number, number, number] }
type Source = '名稱搜尋' | 'Photon 建議' | '地址定位' | 'Google Maps 網址' | 'Google Maps 網址（地址定位）' | '座標'
type Precision = '門牌' | '街道' | '區域' | '地圖中心'
export type LocationResult = Coordinates & {
  name: string, chinese?: string, address: string, source: Source,
  type?: string, precision?: Precision, osm?: string, adjusted?: boolean,
}
type Names = Record<string, string | undefined>
type GeoResult = {
  lat: string, lon: string, name?: string, display_name?: string, category?: string,
  type?: string, addresstype?: string, osm_type?: string, osm_id?: number, namedetails?: Names, address?: Names,
}
type PhotonProperties = {
  name?: string, osm_key?: string, osm_value?: string, osm_type?: string, osm_id?: number,
  street?: string, housenumber?: string, postcode?: string, city?: string, district?: string,
  country?: string, extra?: Names, 'name:zh-Hant'?: string, 'name:zh-TW'?: string, 'name:zh'?: string,
}
export type PhotonFeature = { properties: PhotonProperties, geometry: { coordinates: number[] } }

const typeNames: Record<string, string> = {
  attraction: '景點', palace: '宮殿', castle: '城堡', cathedral: '主教座堂', church: '教堂',
  place_of_worship: '宗教場所', museum: '博物館', gallery: '美術館', park: '公園', garden: '花園',
  station: '車站', halt: '車站', tram_stop: '電車站', bus_stop: '公車站', subway_entrance: '地鐵入口',
  restaurant: '餐廳', cafe: '咖啡廳', bakery: '麵包店', hotel: '飯店', hostel: '旅館',
  supermarket: '超市', marketplace: '市場', shop: '商店', square: '廣場', city: '城市', village: '村落',
  town: '城鎮', suburb: '市郊', administrative: '行政區', peak: '山峰', water: '水域',
  house: '門牌', road: '道路', pedestrian: '步行街',
}

function typeName(category?: string, type?: string) {
  return (type && typeNames[type]) || (category && typeNames[category]) || '地點'
}

export function coordinates(lat: number, lng: number): Coordinates | undefined {
  if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng }
}

async function chineseName(names?: Names) {
  const name = names?.['name:zh-Hant'] || names?.['name:zh-TW'] || names?.['name:zh']
  return name ? (await import('./chinese.ts')).traditional(name) : undefined
}

function addressPrecision(place: GeoResult): Precision {
  if (place.address?.house_number) return '門牌'
  const roads = ['road', 'pedestrian', 'residential', 'footway', 'path', 'cycleway', 'street', 'living_street']
  return roads.some(road => place.address?.[road] || place.addresstype === road) ? '街道' : '區域'
}

export function distinctResults(results: LocationResult[]) {
  const distinct: LocationResult[] = []
  for (const result of results) {
    if (distinct.some(other => result.osm && result.osm === other.osm || distanceMeters(result, other) <= 20)) continue
    distinct.push(result)
    if (distinct.length === 5) break
  }
  return distinct
}

type CacheEntry = { key: string, data: unknown, expires: number }
async function cachedJson<T>(url: string, key: string, signal: AbortSignal, ttl: number): Promise<T> {
  signal.throwIfAborted()
  const storageKey = 'travel-map/geocoding'
  let cache: CacheEntry[] = []
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? '[]') as CacheEntry[]
    cache = stored.filter(entry => entry.expires > Date.now())
    const cached = cache.find(entry => entry.key === key)
    if (cached) return cached.data as T
  } catch { /* Search still works when local storage is unavailable. */ }
  const response = await fetch(url, { signal })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new Error(data.error ?? 'upstream')
  }
  const data = await response.json() as T
  try {
    localStorage.setItem(storageKey, JSON.stringify([{ key, data, expires: Date.now() + ttl }, ...cache].slice(0, 80)))
  } catch { /* A full cache does not prevent searching. */ }
  return data
}

const day = 86_400_000
const normalize = (value: string) => value.trim().replace(/\s+/g, ' ')

export async function searchPlaces(text: string, view: MapView | undefined, signal: AbortSignal,
  source: Source = '名稱搜尋') {
  const params = new URLSearchParams({ ...geocoderOptions, q: normalize(text), limit: '10' })
  if (view?.bounds && view.zoom > 1) {
    const [left, south, right, north] = view.bounds
    const worldShift = 360 * Math.round(((left + right) / 2 - view.lng) / 360)
    const west = Math.max(-180, left - worldShift)
    const east = Math.min(180, right - worldShift)
    if (right - left < 360 && east > west) {
      params.set('viewbox', [west, north, east, south].map(value => value.toFixed(4)).join(','))
      params.set('bounded', '0')
    }
  }
  const key = new URLSearchParams(params)
  key.set('q', normalize(text).toLowerCase())
  const rows = await cachedJson<GeoResult[]>(`${worker}/nominatim/search?${params}`, 'search?' + key, signal, 30 * day)
  const results = await Promise.all(rows.map(async row => {
    const point = coordinates(Number(row.lat), Number(row.lon))
    if (!point) return
    return {
      ...point, source, name: row.name || row.display_name?.split(',')[0] || '地點',
      chinese: await chineseName(row.namedetails), address: row.display_name ?? '',
      type: typeName(row.category, row.type), osm: row.osm_type && row.osm_id ? row.osm_type + row.osm_id : undefined,
      precision: source === '名稱搜尋' ? undefined : addressPrecision(row),
    }
  }))
  return distinctResults(results.filter(result => result !== undefined))
}

export async function reversePlace(point: Coordinates, signal: AbortSignal) {
  const params = new URLSearchParams({ ...geocoderOptions, lat: point.lat.toFixed(6), lon: point.lng.toFixed(6), zoom: '18' })
  const row = await cachedJson<GeoResult>(`${worker}/nominatim/reverse?${params}`, 'reverse?' + params, signal, 30 * day)
  return row.display_name ?? ''
}

function photonRank(properties: PhotonProperties) {
  const { osm_key: key, osm_value: value } = properties
  if (key === 'tourism' || key === 'historic' || [ 'place_of_worship', 'museum', 'palace', 'castle', 'park', 'garden' ].includes(value ?? '')) return 0
  if (key === 'railway' || key === 'public_transport') return 1
  if (key === 'place' || key === 'boundary' || value === 'square') return 3
  return 2
}

export function rankPhoton(features: PhotonFeature[]) {
  return features.filter(feature => feature.properties.osm_key !== 'highway')
    .sort((a, b) => photonRank(a.properties) - photonRank(b.properties))
}

export async function photonPlaces(text: string, view: MapView | undefined, signal: AbortSignal) {
  const q = normalize(text)
  const params = new URLSearchParams({ q, lang: 'de', limit: '10', osm_tag: '!highway' })
  if (view && view.zoom > 2) {
    params.set('lat', view.lat.toFixed(4))
    params.set('lon', view.lng.toFixed(4))
    params.set('zoom', String(Math.round(view.zoom)))
  }
  const key = new URLSearchParams(params)
  key.set('q', q.toLowerCase())
  const data = await cachedJson<{ features: PhotonFeature[] }>('https://photon.komoot.io/api/?' + params, 'photon?' + key, signal, day)
  const results = await Promise.all(rankPhoton(data.features).map(async feature => {
    const [lng, lat] = feature.geometry.coordinates
    const point = coordinates(lat, lng)
    if (!point) return
    const props = feature.properties
    const address = [[props.street, props.housenumber].filter(Boolean).join(' '), props.postcode, props.city ?? props.district, props.country]
      .filter(Boolean).join(', ')
    return {
      ...point, name: props.name || props.street || address || '地點', source: 'Photon 建議' as const, address,
      type: typeName(props.osm_key, props.osm_value), chinese: await chineseName({ ...props.extra,
        'name:zh-Hant': props['name:zh-Hant'] ?? props.extra?.['name:zh-Hant'],
        'name:zh-TW': props['name:zh-TW'] ?? props.extra?.['name:zh-TW'],
        'name:zh': props['name:zh'] ?? props.extra?.['name:zh'],
      }),
      osm: props.osm_type && props.osm_id ? props.osm_type + props.osm_id : undefined,
    }
  }))
  return distinctResults(results.filter(result => result !== undefined))
}

export function googleLink({ lat, lng }: Coordinates) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${lat},${lng}`)
}

export async function locateGoogle(value: string, view: MapView | undefined, signal: AbortSignal,
  search = searchPlaces, simplify = async (text: string) => (await import('./chinese.ts')).simplified(text)): Promise<LocationResult | undefined> {
  let url = fullMapsUrl(value)
  if (shortMapsUrl(value)) {
    try {
      const response = await fetch(worker + '/resolve?url=' + encodeURIComponent(value), { signal })
      if (!response.ok) throw new Error('shortlink')
      url = fullMapsUrl(await response.text())
    } catch {
      signal.throwIfAborted()
      throw new Error('shortlink')
    }
  }
  if (!url) return
  const point = parseMapsPlace(url.href)
  if (point) return { ...point, address: point.address ?? '', source: 'Google Maps 網址',
    precision: point.precision === 'center' ? '地圖中心' : undefined }
  const query = parseMapsQuery(url)
  if (!query) return
  if (query.kind === 'coordinates') return { lat: query.lat, lng: query.lng, name: '', address: '', source: 'Google Maps 網址' }
  if ('address' in query && query.address) {
    const source = 'Google Maps 網址（地址定位）'
    const [hit] = await search(query.address, view, signal, source)
    const result = hit ?? (await search(query.query, view, signal, source))[0]
    if (result) return { ...result, name: query.name, chinese: undefined }
    return
  }
  const name = withoutCountry(query.name)
  const [hit] = await search(name, view, signal)
  const simpler = hit ? name : await simplify(name)
  const result = hit ?? (simpler !== name ? (await search(simpler, view, signal))[0] : undefined)
  if (result) return { ...result, source: 'Google Maps 網址', name, chinese: undefined }
}

export function searchMessage(reason: unknown) {
  const code = reason instanceof Error ? reason.message : ''
  if (code === 'shortlink') return '無法展開 Google Maps 短網址。' + safariHint + '也可以改用名稱或地址。'
  const messages: Record<string, string> = {
    busy: '地點搜尋忙碌，請稍後再試。', daily_limit: '今日搜尋已達上限。',
    upstream: '地點搜尋服務暫時無法使用。', disabled: '名稱搜尋暫停使用。',
  }
  return (messages[code] ?? messages.upstream) + '也可以貼上 Google Maps 完整網址或輸入座標。'
}
