import type { Region } from '../model/index.ts'
import { distanceMeters } from '../places/google-maps.ts'
import { chineseName } from '../places/search.ts'
import { workerUrl } from '../worker-url.ts'
import type { MapGroup } from './map-plan.ts'
import { mapFileName, regionLabel, validMapLabel } from './regions.ts'

type ReversePlace = { name?: string; namedetails?: Record<string, string>; address?: { country_code?: string } }
type MapTitle = { english: string; country: string; label: string }
const cacheKey = 'travel-map/map-titles'
const fallback = { english: '', country: '', label: '地圖' }
const letters: Record<string, string> = { ß: 'ss', ø: 'o', æ: 'ae', ł: 'l', œ: 'oe', ð: 'd', đ: 'd', þ: 'th', ı: 'i' }

export function mapSlug(english: string, country: string) {
  const code = /^[a-z]{2}$/i.test(country) ? country.toLowerCase() : ''
  return english.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[ßøæłœðđþı]/g, char => letters[char]).replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 36).replace(/-+$/g, '') || (code ? `map-${code}` : 'map')
}

const cleanLabel = (value: string) => [...value.replace(/\p{Cc}/gu, ' ').trim()].slice(0, 40).join('').trimEnd()

async function titleFromReverse(row: ReversePlace | null): Promise<MapTitle | undefined> {
  if (!row || typeof row !== 'object') return
  const names = Object.fromEntries(Object.entries(row.namedetails ?? {}).filter(([, value]) => typeof value === 'string'))
  const english = names['name:en'] || (typeof row.name === 'string' ? row.name : '')
  const local = names.name || english
  const label = cleanLabel(await chineseName(names) || local || english)
  if (!label) return
  return { english, country: typeof row.address?.country_code === 'string' ? row.address.country_code : '', label }
}

export function mapNamingPoint(group: MapGroup) {
  const [west, south, east, north] = group.bbox
  const center = { lng: (west + east) / 2, lat: (south + north) / 2 }
  return [...group.places].sort((a, b) => distanceMeters(a, center) - distanceMeters(b, center) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0]
}

function readTitle(key: string): MapTitle | undefined {
  try {
    const title = JSON.parse(localStorage.getItem(cacheKey + '/' + key) ?? 'null')
    if (typeof title?.english === 'string' && typeof title.country === 'string' && validMapLabel(title.label)) return title
  } catch { /* A cache miss also covers unavailable storage. */ }
}

function wait(ms: number, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal.reason) }
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, ms)
    signal.addEventListener('abort', abort, { once: true })
  })
}

let reverseQueue = Promise.resolve()

export async function resolveMapTitles(groups: readonly MapGroup[], signal: AbortSignal,
  { online = navigator.onLine, request = fetch, pause = wait } = {}) {
  const result: (MapTitle | undefined)[] = []
  for (const group of groups) {
    signal.throwIfAborted()
    const { lat, lng } = mapNamingPoint(group)
    const params = new URLSearchParams({
      lat: lat.toFixed(3), lon: lng.toFixed(3), zoom: '10', namedetails: '1', addressdetails: '1', 'accept-language': 'en',
    })
    const key = params.toString()
    const cached = readTitle(key)
    if (cached || !online) { result.push(cached); continue }
    const next = reverseQueue.then(async () => {
      signal.throwIfAborted()
      const cached = readTitle(key)
      if (cached) return cached
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          const response = await request(`${workerUrl}/nominatim/reverse?${params}`, { signal })
          const row = await response.json()
          signal.throwIfAborted()
          if (!response.ok && row?.error === 'busy' && attempt === 0) { await pause(1100, signal); continue }
          const title = response.ok ? await titleFromReverse(row) : undefined
          signal.throwIfAborted()
          if (!title) break
          try { localStorage.setItem(cacheKey + '/' + key, JSON.stringify(title)) } catch { /* Keep the result usable. */ }
          return title
        }
      } catch { signal.throwIfAborted() }
      return fallback
    })
    reverseQueue = next.then(() => {}, () => {})
    result.push(await next)
  }
  return result
}

function unique(base: string, used: Set<string>, separator: string, limit: number) {
  let value = base
  for (let i = 2; used.has(value); i++) {
    const suffix = separator + i
    value = [...base].slice(0, limit - suffix.length).join('').replace(/[-\s]+$/g, '') + suffix
  }
  used.add(value)
  return value
}

export function allocateMapNames(titles: readonly MapTitle[], host: readonly Region[], owned: readonly Region[], phone: readonly Region[]) {
  const names = [...host, ...owned, ...phone].map(region => mapFileName(region.file))
  const usedNames = new Set(names.filter(name => name !== undefined))
  const labels = new Set(host.map(region => regionLabel(region)))
  return titles.map(title => ({
    name: unique(mapSlug(title.english, title.country), usedNames, '-', 36),
    label: unique(cleanLabel(title.label) || fallback.label, labels, ' ', 40),
  }))
}
