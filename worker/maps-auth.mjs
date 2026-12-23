const project = 'travel-map-ba5ce'
const issuer = `https://securetoken.google.com/${project}`
const keyUrl = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'

export const tripCreators = Object.freeze(['nv6AZWIb7IQiVyOZ3HNqGBYpFcO2'])
const authenticators = new WeakMap()

function decode(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invalid JWT encoding')
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), letter => letter.charCodeAt(0))
}

function jsonSegment(value) {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decode(value)))
}

export function createMapsAuthenticator(upstream, now = Date.now) {
  let keySet

  async function refresh() {
    const response = await upstream(keyUrl, { redirect: 'manual', signal: AbortSignal.timeout(8000) })
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      throw new Error('Firebase signing keys unavailable')
    }
    const age = response.headers.get('Cache-Control')?.match(/(?:^|,)\s*max-age\s*=\s*(\d+)/i)
    const seconds = age ? Number(age[1]) : 0
    const elapsed = Number(response.headers.get('Age')) || 0
    const expiresAt = now() + Math.max(0, seconds - elapsed) * 1000
    const { keys } = await response.json()
    const byId = new Map()
    for (const jwk of keys) {
      if (jwk.kty !== 'RSA' || typeof jwk.kid !== 'string' || jwk.d || (jwk.alg && jwk.alg !== 'RS256')) continue
      const key = await crypto.subtle.importKey('jwk', jwk, {
        name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256',
      }, false, ['verify'])
      byId.set(jwk.kid, key)
    }
    if (!byId.size) throw new Error('Firebase signing keys unavailable')
    keySet = { expiresAt, byId }
    return keySet
  }

  return async authorization => {
    const token = authorization?.match(/^Bearer ([^\s]+)$/i)?.[1]
    if (!token) return 401
    try {
      const segments = token.split('.')
      if (segments.length !== 3) return 401
      const [headerPart, payloadPart, signaturePart] = segments
      const header = jsonSegment(headerPart)
      if (header?.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) return 401
      const claims = jsonSegment(payloadPart)
      const signature = decode(signaturePart)
      const currentTime = now() / 1000
      if (claims?.aud !== project || claims.iss !== issuer || !Number.isFinite(claims.exp) ||
          claims.exp <= currentTime || !Number.isFinite(claims.iat) || claims.iat >= currentTime ||
          !Number.isFinite(claims.auth_time) || claims.auth_time >= currentTime ||
          typeof claims.sub !== 'string' || !claims.sub.trim()) return 401

      const cached = keySet && keySet.expiresAt > now()
      let key
      try {
        const keys = cached ? keySet : await refresh()
        key = keys.byId.get(header.kid)
        if (!key && cached) key = (await refresh()).byId.get(header.kid)
      } catch {
        return 503
      }
      if (!key || !await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature,
        new TextEncoder().encode(`${headerPart}.${payloadPart}`))) return 401

      return tripCreators.includes(claims.sub) && claims.firebase?.sign_in_provider === 'google.com' ? 200 : 403
    } catch {
      return 401
    }
  }
}

export function authenticateMapsRequest(request, upstream) {
  if (!authenticators.has(upstream)) authenticators.set(upstream, createMapsAuthenticator(upstream))
  return authenticators.get(upstream)(request.headers.get('Authorization'))
}
