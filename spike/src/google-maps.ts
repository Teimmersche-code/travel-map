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
  const encodedName = url.pathname.match(/\/place\/([^/]+)/)?.[1] ?? ''
  let name = ''
  try { name = decodeURIComponent(encodedName.replaceAll('+', ' ')) } catch { /* Coordinates remain usable. */ }
  return { lat, lng, name, precision: place ? 'place' : 'center' }
}
