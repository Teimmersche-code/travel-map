import { fullMapsUrl, shortMapsUrl } from '../src/places/google-maps.ts'
import { isNominatimRoute, upstreamUrl } from './query.mjs'
import { handleMapsRequest, isMapsRoute } from './maps-router.mjs'

const origins = new Set([
  'https://travel-map-ba5ce.web.app',
  'https://travel-map-ba5ce.firebaseapp.com',
  'http://localhost:5173',
  'http://127.0.0.1:5173'
])
const redirectCodes = new Set([301, 302, 303, 307, 308])
const maxHops = 5

function trustedTarget(value) {
  const url = new URL(value)
  if (url.protocol === 'https:' && !url.port && !url.username && !url.password &&
    url.hostname === 'consent.google.com') return url
  return shortMapsUrl(url.href) ?? fullMapsUrl(url.href)
}

async function resolve(url, upstream) {
  const seen = new Set()
  const signal = AbortSignal.timeout(8000)
  for (let hops = 0; hops <= maxHops; hops++) {
    if (fullMapsUrl(url.href)) return url.href
    if (seen.has(url.href)) throw new Error('Redirect loop')
    seen.add(url.href)
    if (url.hostname === 'consent.google.com') {
      if (hops === maxHops) break
      const next = trustedTarget(url.searchParams.get('continue') ?? '')
      if (!next || next.hostname === 'consent.google.com') throw new Error('Invalid consent target')
      url = next
      continue
    }
    const response = await upstream(url.href, { redirect: 'manual', signal })
    const location = response.headers.get('Location')
    await response.body?.cancel()
    if (redirectCodes.has(response.status)) {
      if (!location || hops === maxHops) break
      const next = trustedTarget(new URL(location, url).href)
      if (!next) throw new Error('Invalid redirect target')
      url = next
      continue
    }
    throw new Error('No final Maps URL')
  }
  throw new Error('Redirect limit exceeded')
}

export async function handleRequest(request, upstream = fetch, env = {}) {
  const origin = request.headers.get('Origin')
  const headers = new Headers({
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    Vary: 'Origin'
  })
  const reply = (body, status) => new Response(body, { status, headers })
  const url = new URL(request.url)
  if (!origins.has(origin)) {
    if (isMapsRoute(url.pathname)) {
      headers.set('Content-Type', 'application/json; charset=utf-8')
      return reply('{"error":"origin_denied"}', 403)
    }
    return reply('Origin denied', 403)
  }
  headers.set('Access-Control-Allow-Origin', origin)
  if (isMapsRoute(url.pathname)) return handleMapsRequest(request, url.pathname, headers, env, upstream)
  if (url.pathname !== '/resolve' && !isNominatimRoute(url.pathname)) return reply('Not found', 404)
  if (request.method === 'OPTIONS') {
    headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS')
    return reply(null, 204)
  }
  if (request.method !== 'GET') return reply('Method denied', 405)
  if (url.pathname !== '/resolve') {
    headers.set('Content-Type', 'application/json; charset=utf-8')
    if ((env.NOMINATIM_ENABLED ?? 'true') !== 'true') return reply('{"error":"disabled"}', 503)
    try {
      const target = upstreamUrl(url, env.NOMINATIM_BASE_URL)
      if (!target) return reply('{"error":"invalid_parameters"}', 400)
      const coordinator = env.NOMINATIM.getByName('global')
      const { body, status } = await coordinator.query(target.href)
      return reply(body, status)
    } catch {
      return reply('{"error":"upstream"}', 503)
    }
  }
  const input = url.searchParams.get('url')
  const start = input && input.length <= 2048 && shortMapsUrl(input)
  if (!start) return reply('Invalid Maps short URL', 400)
  try {
    return reply(await resolve(start, upstream), 200)
  } catch {
    return reply('Maps redirect unavailable', 502)
  }
}
