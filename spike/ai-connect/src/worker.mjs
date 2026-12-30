import OAuthProvider from '@cloudflare/workers-oauth-provider'
import { callback, login, scope } from './login.mjs'
import { mcp, summary } from './mcp.mjs'
import { validUpdate } from './summary.mjs'
import html from './paste.html'
import css from './page.css'
import icon from './icon.png'
import manifest from './manifest.webmanifest'
import script from '../dist/page.txt'

export { Summary } from './summary.mjs'

const origin = 'https://travel-map-ai-test.viatharos.workers.dev'
const assets = new Map([
  ['/paste', [html, 'text/html; charset=utf-8']],
  ['/paste/page.css', [css, 'text/css']],
  ['/paste/page.js', [script, 'text/javascript']],
  ['/paste/icon.png', [icon, 'image/png']],
  ['/paste/manifest.webmanifest', [manifest, 'application/manifest+json']],
])
const steps = new Map([
  ['/authorize', 'consent'], ['/google/callback', 'google'], ['/register', 'registration'],
  ['/oauth/token', 'token'], ['/mcp', 'mcp'], ['/test/summary', 'update'],
  ['/.well-known/oauth-authorization-server', 'metadata'],
  ['/.well-known/oauth-protected-resource/mcp', 'metadata'],
])

export function createWorker(base = origin) {
  const oauth = new OAuthProvider({
    apiRoute: '/mcp',
    apiHandler: mcp,
    defaultHandler: login,
    authorizeEndpoint: '/authorize',
    tokenEndpoint: '/oauth/token',
    clientRegistrationEndpoint: '/register',
    resourceMetadata: { resource: base + '/mcp', authorization_servers: [base] },
    scopesSupported: [scope],
    requiredScopes: [scope],
    clientIdMetadataDocumentEnabled: true,
    clientIdMetadataDocumentFallback: false,
    refreshTokenIdleTTL: 30 * 86400,
    refreshTokenTTL: 30 * 86400,
    onError() {},
    clientRegistrationCallback({ clientMetadata }) {
      if (clientMetadata.redirect_uris?.length !== 1 || clientMetadata.redirect_uris[0] !== callback ||
          (clientMetadata.scope !== undefined && clientMetadata.scope !== scope)) {
        return { code: 'invalid_client_metadata', description: 'Invalid redirect URI or scope' }
      }
    },
  })

  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url)
      const path = url.pathname
      const log = { step: steps.get(path) ?? 'other' }
      let response
      try {
        response = url.origin === base
          ? await route(request, path, env, ctx, oauth, log)
          : new Response(null, { status: 404 })
      } catch {
        response = new Response(null, { status: 500 })
      }
      const headers = new Headers(response.headers)
      headers.set('X-Robots-Tag', 'noindex')
      headers.set('X-Content-Type-Options', 'nosniff')
      headers.set('Referrer-Policy', 'no-referrer')
      headers.set('Cache-Control', 'no-store')
      // Chromium also applies form-action to the redirects after consent or cancellation.
      const formAction = path === '/authorize' ? '' : "form-action 'self'; "
      headers.set('Content-Security-Policy',
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; manifest-src 'self'; " +
        "base-uri 'none'; " + formAction + "frame-ancestors 'none'")
      if ((log.step === 'consent' || log.step === 'google') && response.status >= 400) {
        log.reason ??= response.status === 503 ? 'unavailable' : 'exception'
      }
      console.log({ ...log, status: response.status })
      return new Response(response.body, { status: response.status, headers })
    },
  }
}

async function route(request, path, env, ctx, oauth, log) {
  const asset = assets.get(path)
  if (asset && request.method === 'GET') {
    return new Response(asset[0], { headers: { 'Content-Type': asset[1] } })
  }
  const secrets = [env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, env.ALLOWED_EMAILS, env.TEST_ADMIN_KEY]
  if (env.TEST_ENABLED !== 'true' || secrets.some(value => !value?.trim()) || !env.OAUTH_KV || !env.SUMMARY) {
    return new Response(null, { status: 503 })
  }
  if (path === '/test/summary') return update(request, env)
  if (path === '/oauth/token' && request.method === 'POST') {
    const params = new URLSearchParams(await request.clone().text())
    const grant = params.get('grant_type')
    if (grant === 'authorization_code' &&
        (params.getAll('redirect_uri').length !== 1 || params.get('redirect_uri') !== callback ||
          !/^[A-Za-z0-9._~-]{43,128}$/.test(params.get('code_verifier')))) {
      return Response.json({ error: 'invalid_grant' }, { status: 400 })
    }
    if (grant === 'refresh_token') log.step = 'refresh'
    if (params.has('scope') && params.get('scope') !== scope) {
      return Response.json({ error: 'invalid_scope' }, { status: 400 })
    }
  }
  if (log.step === 'consent' || log.step === 'google') {
    return oauth.fetch(request, { ...env, loginLog: log }, ctx)
  }
  return oauth.fetch(request, env, ctx)
}

async function update(request, env) {
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  const encode = new TextEncoder()
  const digest = value => crypto.subtle.digest('SHA-256', encode.encode(value))
  const sent = await digest(request.headers.get('Authorization') ?? '')
  const expected = await digest('Bearer ' + env.TEST_ADMIN_KEY)
  if (!crypto.subtle.timingSafeEqual(sent, expected)) {
    return new Response(null, { status: 401 })
  }
  const body = await request.json().catch(() => null)
  if (!validUpdate(body)) return new Response(null, { status: 400 })
  return summary(env).fetch('https://summary/update', { method: 'POST', body: JSON.stringify(body) })
}

export default createWorker()
