const common = ['accept-language', 'addressdetails', 'namedetails', 'extratags']
const routes = new Map([
  ['/nominatim/search', new Set([...common, 'q', 'limit', 'viewbox', 'bounded', 'countrycodes'])],
  ['/nominatim/reverse', new Set([...common, 'lat', 'lon', 'zoom'])]
])

export const isNominatimRoute = path => routes.has(path)

function coordinate(value, max) {
  return value !== null && value.trim() !== '' && Number.isFinite(Number(value)) && Math.abs(Number(value)) <= max
}

export function upstreamUrl(url, base = 'https://nominatim.openstreetmap.org') {
  const allowed = routes.get(url.pathname)
  if (!allowed) return
  const params = new URLSearchParams()
  for (const [key, value] of url.searchParams) {
    if (!allowed.has(key) || params.has(key)) return
    if (key === 'countrycodes' && !/^[a-z]{2}(?:,[a-z]{2}){0,9}$/i.test(value)) return
    if (key === 'extratags' && value !== '1' && value !== '0') return
    params.set(key, key === 'q' ? value.trim().replace(/\s+/g, ' ') : value)
  }
  if (url.pathname.endsWith('/search')) {
    if (!params.get('q') || (params.has('limit') && !/^(?:[1-9]|10)$/.test(params.get('limit')))) return
  } else if (!coordinate(params.get('lat'), 90) || !coordinate(params.get('lon'), 180)) {
    return
  }
  params.set('format', 'jsonv2')
  params.sort()
  const target = new URL(url.pathname.slice('/nominatim/'.length), base.replace(/\/+$/, '') + '/')
  target.search = params.toString()
  return target
}

export function cacheKey(href) {
  const key = new URL(href)
  if (key.searchParams.has('q')) key.searchParams.set('q', key.searchParams.get('q').toLowerCase())
  return key.href
}
