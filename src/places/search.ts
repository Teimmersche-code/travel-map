import { distanceMeters, nameSearchBox, nameSearchRadius, fullMapsUrl, mapsPlaceDetails, parseMapsPlace, parseMapsQuery, shortMapsUrl, withoutCountry,
  type Coordinates } from './google-maps.ts'
import { typeName } from './place-types.ts'

const worker = 'https://travel-map-shortlink.viatharos.workers.dev'
const geocoderOptions = { extratags: '1', namedetails: '1', addressdetails: '1' }
export const safariHint = '請在 Google Maps App 分享後選「以 Safari 開啟」，再從網頁版複製完整網址。'
export type MapView = Coordinates & { zoom: number, bounds?: [number, number, number, number] }
type Source = '名稱搜尋' | 'Photon 建議' | '地址定位' | 'Google Maps 網址' | 'Google Maps 網址（名稱定位）' | 'Google Maps 網址（地址定位）' | 'Google Maps 網址（城鎮定位）' | '座標'
type Precision = '門牌' | '街道' | '區域' | '地圖中心'
export type LocationResult = Coordinates & {
  name: string, chinese?: string, address: string, source: Source,
  type?: string, precision?: Precision, osm?: string, adjusted?: boolean,
  city?: string, country?: string, wikidata?: string, translationName?: string, machineTranslated?: boolean,
  geocoder?: 'Nominatim' | 'Photon',
}
type Names = Record<string, string | undefined>
type GeoResult = {
  lat: string, lon: string, name?: string, display_name?: string, category?: string,
  type?: string, addresstype?: string, osm_type?: string, osm_id?: number, namedetails?: Names, address?: Names, extratags?: Names,
}
type PhotonProperties = {
  name?: string, osm_key?: string, osm_value?: string, osm_type?: string, osm_id?: number,
  street?: string, housenumber?: string, postcode?: string, city?: string, district?: string,
  country?: string, countrycode?: string, county?: string, state?: string, extra?: Names, 'name:zh-Hant'?: string, 'name:zh-TW'?: string, 'name:zh'?: string,
}
export type PhotonFeature = { properties: PhotonProperties, geometry: { coordinates: number[] } }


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
  const seenOsm = new Set<string>()
  for (const result of results) {
    if (result.osm) {
      if (seenOsm.has(result.osm)) continue
      seenOsm.add(result.osm)
    }
    if (distinct.some(other => result.name === other.name && result.chinese === other.chinese && result.type === other.type &&
      result.city === other.city && distanceMeters(result, other) <= 300)) continue
    distinct.push(result)
    if (distinct.length === 5) break
  }
  return distinct
}

type CacheEntry = { key: string, data: unknown, expires: number }
async function cachedJson<T>(url: string, key: string, signal: AbortSignal, ttl: number, valid?: (data: T) => boolean): Promise<T> {
  signal.throwIfAborted()
  const storageKey = 'travel-map/geocoding'
  let cache: CacheEntry[] = []
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? '[]') as CacheEntry[]
    cache = stored.filter(entry => entry.expires > Date.now())
    const cached = cache.find(entry => entry.key === key)
    if (cached && (!valid || valid(cached.data as T))) return cached.data as T
  } catch { /* Search still works when local storage is unavailable. */ }
  const response = await fetch(url, { signal })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new Error(data.error ?? 'upstream')
  }
  const data = await response.json() as T
  signal.throwIfAborted()
  if (valid && !valid(data)) throw new Error('upstream')
  try {
    localStorage.setItem(storageKey, JSON.stringify([{ key, data, expires: Date.now() + ttl }, ...cache].slice(0, 80)))
  } catch { /* A full cache does not prevent searching. */ }
  return data
}

const day = 86_400_000
const normalize = (value: string) => value.trim().replace(/\s+/g, ' ')

export function searchViewbox(view?: MapView) {
  if (view?.bounds && view.zoom > 1) {
    const [left, south, right, north] = view.bounds
    const worldShift = 360 * Math.round(((left + right) / 2 - view.lng) / 360)
    const west = Math.max(-180, left - worldShift)
    const east = Math.min(180, right - worldShift)
    if (right - left < 360 && east > west) {
      return [west, north, east, south].map(value => value.toFixed(4)).join(',')
    }
  }
}

export async function searchPlaces(text: string, view: MapView | undefined, signal: AbortSignal,
  source: Source = '名稱搜尋', countries: string[] = [], near?: Coordinates) {
  const params = new URLSearchParams({ ...geocoderOptions, q: normalize(text), limit: '10' })
  if (countries.length) params.set('countrycodes', countries.join(',').toLowerCase())
  const box = near ? nameSearchBox(near) : searchViewbox(view)
  if (box) {
    params.set('viewbox', box)
    params.set('bounded', near ? '1' : '0')
  }
  const key = new URLSearchParams(params)
  key.set('q', normalize(text).toLowerCase())
  const rows = await cachedJson<GeoResult[]>(`${worker}/nominatim/search?${params}`, 'search?' + key, signal, 30 * day)
  const results = await Promise.all(rows.map(async row => {
    const point = coordinates(Number(row.lat), Number(row.lon))
    if (!point) return
    const localName = row.namedetails?.name || row.name
    const address = row.address
    return {
      ...point, source, geocoder: 'Nominatim' as const, name: localName || row.display_name?.split(',')[0] || '地點', translationName: localName,
      city: address?.city || address?.town || address?.village || address?.municipality || address?.county || address?.state,
      country: address?.country_code?.toUpperCase(), wikidata: row.extratags?.wikidata,
      chinese: await chineseName(row.namedetails), address: row.display_name ?? '',
      type: typeName(row.category, row.type), osm: row.osm_type && row.osm_id ? row.osm_type + row.osm_id : undefined,
      precision: near || source === '名稱搜尋' ? undefined : addressPrecision(row),
    }
  }))
  const matches = results.filter(result => result !== undefined)
  return near ? matches : distinctResults(matches)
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

type PhotonResponse = { features: PhotonFeature[] }

function validPhoton(data: PhotonResponse) {
  return Array.isArray(data?.features) && data.features.every(feature => {
    const point = feature?.geometry?.coordinates
    const props = feature?.properties
    return Array.isArray(point) && !!coordinates(point[1], point[0]) &&
      !!props && typeof props === 'object' && !Array.isArray(props) &&
      [props.name, props.street, props.countrycode, props.city, props.district, props.country, props.county, props.state,
        props.osm_key, props.osm_value, props['name:zh'], props['name:zh-Hant'], props['name:zh-TW'],
        props.extra?.['name:zh'], props.extra?.['name:zh-Hant'], props.extra?.['name:zh-TW']]
        .every(value => value == null || typeof value === 'string')
  })
}

export async function photonPlaces(text: string, view: MapView | undefined, signal: AbortSignal, countries: string[] = []) {
  const q = normalize(text)
  const params = new URLSearchParams({ q, lang: 'default', limit: '10', osm_tag: '!highway' })
  for (const code of countries) params.append('countrycode', code.toLowerCase())
  if (view && view.zoom > 2) {
    params.set('lat', view.lat.toFixed(4))
    params.set('lon', view.lng.toFixed(4))
    params.set('zoom', String(Math.round(view.zoom)))
  }
  const key = new URLSearchParams(params)
  key.set('q', q.toLowerCase())
  signal.throwIfAborted()
  const request = new AbortController()
  const cancel = () => request.abort()
  signal.addEventListener('abort', cancel)
  const timeout = setTimeout(cancel, 3000)
  let data: PhotonResponse
  try {
    data = await cachedJson<PhotonResponse>('https://photon.komoot.io/api/?' + params, 'photon?' + key, request.signal, day, validPhoton)
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', cancel)
  }
  const results = await Promise.all(rankPhoton(data.features).map(async feature => {
    const [lng, lat] = feature.geometry.coordinates
    const point = coordinates(lat, lng)
    if (!point) return
    const props = feature.properties
    const address = [[props.street, props.housenumber].filter(Boolean).join(' '), props.postcode, props.city ?? props.district, props.country]
      .filter(Boolean).join(', ')
    return {
      ...point, name: props.name || props.street || address || '地點', source: 'Photon 建議' as const, geocoder: 'Photon' as const, address,
      translationName: props.name, city: props.city || props.district || props.county || props.state,
      country: props.countrycode?.toUpperCase(), wikidata: props.extra?.wikidata,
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
  search = searchPlaces, simplify = async (text: string) => (await import('./chinese.ts')).simplified(text),
  readDetails?: (details: { name: string; address?: string }) => void): Promise<LocationResult | undefined> {
  let url = fullMapsUrl(value)
  if (shortMapsUrl(value)) {
    try {
      const response = await fetch(worker + '/resolve?url=' + encodeURIComponent(value), { signal })
      if (!response.ok) throw new Error('shortlink')
      url = fullMapsUrl(await response.text())
      if (!url) throw new Error('shortlink')
    } catch {
      signal.throwIfAborted()
      throw new Error('shortlink')
    }
  }
  if (!url || /^\/maps\/dir(?:\/|$)/.test(url.pathname)) return
  const point = parseMapsPlace(url.href)
  if (point) return { ...point, address: point.address ?? '', source: 'Google Maps 網址',
    precision: point.precision === 'center' ? '地圖中心' : undefined }
  const query = parseMapsQuery(url)
  if (!query) {
    const details = mapsPlaceDetails(url)
    if (details.name || details.address) readDetails?.(details)
    return
  }
  if (query.kind === 'coordinates') return { lat: query.lat, lng: query.lng, name: '', address: '', source: 'Google Maps 網址' }
  readDetails?.({ name: query.name, address: query.address ?? query.townQuery })
  if (query.address) {
    let source: Source = 'Google Maps 網址（地址定位）'
    const nameSource = 'Google Maps 網址（名稱定位）'
    const onFailure = () => { signal.throwIfAborted(); return [] }
    const [address] = await search(query.address, view, signal, source).catch(onFailure)
    let result = address
    if (address) {
      const matches = await search(query.name, undefined, signal, nameSource, [], address).catch(onFailure)
      // Check all ten candidates before the usual list deduplication and five-row limit.
      const closest = matches.map(place => ({ place, distance: distanceMeters(address, place) }))
        .filter(row => row.distance <= nameSearchRadius).sort((a, b) => a.distance - b.distance)[0]
      if (closest) {
        source = nameSource
        result = { ...closest.place, precision: undefined }
      }
    } else {
      result = (await search(query.query, view, signal, source).catch(onFailure))[0]
    }
    if (result) return { ...result, source, name: query.name, chinese: undefined, translationName: undefined, wikidata: undefined }
    return
  }
  if (query.townQuery) {
    const [exact] = await search(query.query, view, signal, 'Google Maps 網址（地址定位）')
    if (exact) return { ...exact, name: query.name, translationName: undefined, wikidata: undefined, chinese: undefined }
    const [town] = await search(query.townQuery, view, signal, 'Google Maps 網址（城鎮定位）')
    if (town) return { ...town, name: query.name, city: town.city || town.name, precision: '區域',
      translationName: undefined, wikidata: undefined, chinese: undefined }
    return
  }
  const name = withoutCountry(query.name)
  const [hit] = await search(name, view, signal)
  const simpler = hit ? name : await simplify(name)
  const result = hit ?? (simpler !== name ? (await search(simpler, view, signal))[0] : undefined)
  if (result) return { ...result, source: 'Google Maps 網址', name, translationName: undefined, wikidata: undefined, chinese: undefined }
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
