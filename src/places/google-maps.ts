import { countryCodes, countryName } from '../trips/countries.ts'

const googleMapsHosts = new Set([
  'google.com', 'www.google.com', 'maps.google.com',
  'google.com.tw', 'www.google.com.tw', 'maps.google.com.tw',
  'google.at', 'www.google.at', 'maps.google.at',
  'google.de', 'www.google.de', 'maps.google.de',
  'google.co.uk', 'www.google.co.uk', 'maps.google.co.uk'
])

function httpsUrl(input: string): URL | undefined {
  try {
    const url = new URL(input)
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port) return url
  } catch {
    return
  }
}

export function shortMapsUrl(input: string) {
  const url = httpsUrl(input)
  if (!url) return
  if (url.hostname === 'maps.app.goo.gl' && /^\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) return url
  if (url.hostname === 'goo.gl' && /^\/maps\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) return url
}

export function fullMapsUrl(input: string) {
  const url = httpsUrl(input)
  if (url && googleMapsHosts.has(url.hostname) &&
    (/^\/maps(?:\/|$)/.test(url.pathname) || (url.hostname.startsWith('maps.') && url.pathname === '/'))) return url
}

export function parseMapsPlace(input: string) {
  const url = fullMapsUrl(input)
  if (!url) return
  let pathname: string
  try {
    pathname = decodeURI(url.pathname)
  } catch {
    return
  }
  const data = [pathname, ...url.searchParams.values()].join(' ')
  const place = data.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)(?=[!/?&#\s]|$)/)
  const center = pathname.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?=,|\/|$)/)
  const coords = place ?? center
  if (!coords) return
  const lat = Number(coords[1])
  const lng = Number(coords[2])
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return
  const details = mapsPlaceDetails(url)
  return { lat, lng, ...details, precision: place ? 'place' : 'center' }
}

export function mapsPlaceDetails(url: URL) {
  const encodedName = url.pathname.match(/\/place\/([^/]+)/)?.[1] ?? ''
  let name = ''
  try { name = decodeURIComponent(encodedName.replaceAll('+', ' ')) } catch { /* Coordinates remain usable. */ }
  return splitFullPlace(name)
}

const queryCoordinates = /^([+-]?\d+(?:\.\d+)?),\s*([+-]?\d+(?:\.\d+)?)$/
const streetSuffix = /(?:stra(?:ße|sse|ẞe)|gasse|allee|platz|weg|ring|kai|ufer|markt|promenade|steig|damm|zeile)$/iu
const houseNumber = /^\d+\p{L}?(?:[-/]\d+\p{L}?)*$/u

function cjkAddress(value: string) {
  const first = value.split(/[,，]/, 1)[0]
  if (!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(first[0] ?? '')) return
  const index = first.search(/\p{Script=Latin}/u)
  if (index > 0) return { name: first.slice(0, index).trim(), address: value.slice(index).trim() }
}

function splitFullPlace(value: string): { name: string, address?: string } {
  const inline = cjkAddress(value)
  if (inline) return inline
  const comma = value.search(/[,，]/)
  if (comma < 0) return { name: value.trim() }
  const address = value.slice(comma + 1).trim()
  return { name: value.slice(0, comma).trim(), ...(address && { address }) }
}

export function withoutCountry(value: string) {
  const names = [...countryCodes.map(code => countryName(code)), '韓國', '南韓', '臺灣', '台灣', '美國', '英國']
  for (const name of names.sort((a, b) => b.length - a.length)) {
    const rest = value.startsWith(name) ? value.slice(name.length) :
      value.endsWith(name) ? value.slice(0, -name.length) : undefined
    if (rest === undefined) continue
    const trimmed = rest.replace(/^[\s,，]+|[\s,，]+$/g, '')
    return [...trimmed].length >= 3 ? trimmed : value
  }
  return value
}

type MapsQuery = { kind: 'coordinates'; lat: number; lng: number } |
  { kind: 'text'; query: string; name: string; address?: string; townQuery?: string }

export function parseMapsQuery(url: URL): MapsQuery | undefined {
  const query = (url.searchParams.get('q') ?? '').trim().replace(/\s+/g, ' ')
  if (!query) return
  const coords = query.match(queryCoordinates)
  if (coords) {
    const lat = Number(coords[1])
    const lng = Number(coords[2])
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { kind: 'coordinates' as const, lat, lng }
    return
  }

  const inline = cjkAddress(query)
  if (inline) return { kind: 'text' as const, query, ...inline }
  const parts = query.split(/[,，]/).map(part => part.trim())
  for (const [index, part] of parts.slice(0, 2).entries()) {
    const words = part.split(' ')
    if (words.length < 2 || !houseNumber.test(words.at(-1) ?? '')) continue
    const streetWord = words.at(-2) ?? ''
    if (!streetSuffix.test(streetWord)) continue
    if (index === 1 && parts[0]) {
      return { kind: 'text' as const, query, name: parts[0], address: parts.slice(1).join(', ') }
    }
    const modifier = words.at(-3) ?? ''
    const streetStart = words.length - (streetWord.match(streetSuffix)?.[0].length === streetWord.length ||
      /^[\p{Lu}][\p{L}-]+er$/u.test(modifier) ? 3 : 2)
    if (streetStart > 0) {
      const address = [words.slice(streetStart).join(' '), ...parts.slice(1)].join(', ')
      return { kind: 'text' as const, query, name: words.slice(0, streetStart).join(' '), address }
    }
    break
  }
  const townQuery = parts.slice(1).join(', ').trim()
  return { kind: 'text' as const, query, name: parts[0], ...(townQuery && { townQuery }) }
}

export type Coordinates = { lat: number, lng: number }

const earthRadius = 6_371_008.8
export const nameSearchRadius = 5000
export function nameSearchBox({ lat, lng }: Coordinates) {
  const dy = nameSearchRadius / earthRadius * 180 / Math.PI
  const dx = dy / Math.cos(lat * Math.PI / 180)
  return [Math.max(-180, lng - dx), Math.min(90, lat + dy), Math.min(180, lng + dx), Math.max(-90, lat - dy)].join(',')
}

export function distanceMeters(a: Coordinates, b: Coordinates) {
  const radians = Math.PI / 180
  const lat = (b.lat - a.lat) * radians
  const lng = (b.lng - a.lng) * radians
  const h = Math.sin(lat / 2) ** 2 + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin(lng / 2) ** 2
  return 2 * earthRadius * Math.asin(Math.sqrt(Math.min(1, h)))
}
