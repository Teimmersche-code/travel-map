import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

export const base = 'http://127.0.0.1:8793'
export const redirect = 'https://claude.ai/api/mcp/auth_callback'
export const cimd = 'https://client.example/claude'
const verifier = 'a'.repeat(64)
const challenge = createHash('sha256').update(verifier).digest('base64url')
const json = { 'Content-Type': 'application/json' }

export function flow(fetcher) {
  function send(path, options = {}) {
    return fetcher(base + path, { ...options, redirect: 'manual' })
  }

  async function register(overrides = {}) {
    return send('/register', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({
        redirect_uris: [redirect],
        client_name: 'Claude',
        token_endpoint_auth_method: 'none',
        ...overrides,
      }),
    })
  }

  function authorizePath(client_id, overrides = {}) {
    const query = new URLSearchParams({
      client_id, redirect_uri: redirect, response_type: 'code', scope: 'summary:read',
      code_challenge: challenge, code_challenge_method: 'S256',
      state: 'claude-state', resource: base + '/mcp', ...overrides,
    })
    return '/authorize?' + query
  }

  function authorize(clientId, overrides) {
    return send(authorizePath(clientId, overrides))
  }

  async function consent(clientId) {
    const response = await authorize(clientId)
    const html = await response.text()
    assert.equal(response.status, 200, html)
    assert.match(response.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/)
    const handle = html.match(/name="handle" value="([^"]+)"/)[1]
    const cookie = response.headers.get('set-cookie').split(';')[0]
    return { handle, cookie, html }
  }

  function approve({ cookie, handle }, decision = 'approve') {
    return send('/authorize', {
      method: 'POST',
      headers: { cookie },
      body: new URLSearchParams({ handle, decision }),
    })
  }

  async function google(clientId, overrides = {}) {
    const reply = await approve(await consent(clientId))
    assert.equal(reply.status, 303)
    const url = new URL(reply.headers.get('location'))
    assert.equal(url.origin, 'https://accounts.google.com')
    const params = url.searchParams
    assert.equal(params.get('scope'), 'openid email')
    assert.equal(params.get('code_challenge_method'), 'S256')
    assert.equal(params.get('redirect_uri'), base + '/google/callback')
    const code = btoa(JSON.stringify({
      nonce: params.get('nonce'), challenge: params.get('code_challenge'), overrides,
    }))
    const query = new URLSearchParams({ code, state: params.get('state') })
    const cookie = reply.headers.getSetCookie().find(line => line.includes('upstream-')).split(';')[0]
    return { query, cookie }
  }

  function finish({ query, cookie }) {
    return send('/google/callback?' + query, { headers: { cookie } })
  }

  async function codeFor(clientId) {
    const response = await finish(await google(clientId))
    assert.equal(response.status, 302, await response.text())
    const url = new URL(response.headers.get('location'))
    assert.equal(url.origin + url.pathname, redirect)
    assert.equal(url.searchParams.get('state'), 'claude-state')
    return url.searchParams.get('code')
  }

  function token(data) {
    return send('/oauth/token', { method: 'POST', body: new URLSearchParams(data) })
  }

  function exchange(client_id, code, overrides = {}) {
    return token({ grant_type: 'authorization_code', client_id, code, redirect_uri: redirect,
      code_verifier: verifier, resource: base + '/mcp', ...overrides })
  }

  function rpc(token, method, params) {
    const headers = { ...json }
    if (token) headers.Authorization = 'Bearer ' + token
    return send('/mcp', { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
  }

  async function call(token, name, args) {
    const response = await rpc(token, 'tools/call', { name, arguments: args })
    assert.equal(response.status, 200)
    return (await response.json()).result
  }

  async function complete(clientId) {
    const client_id = clientId ?? (await (await register()).json()).client_id
    const code = await codeFor(client_id)
    const issued = await (await exchange(client_id, code)).json()
    assert.ok(issued.access_token, JSON.stringify(issued))
    const refresh = await token({ grant_type: 'refresh_token', client_id, refresh_token: issued.refresh_token })
    const rotated = await refresh.json()
    assert.ok(rotated.refresh_token)
    assert.notEqual(rotated.refresh_token, issued.refresh_token)
    const access = rotated.access_token
    const init = await rpc(access, 'initialize', { protocolVersion: '2025-11-25' })
    assert.equal((await init.json()).result.protocolVersion, '2025-11-25')
    const listed = (await (await rpc(access, 'tools/list')).json()).result.tools
    assert.deepEqual(listed.map(tool => tool.name), ['get_overview', 'read_sections', 'get_paste_format'])
    assert.ok(listed.every(tool => tool.annotations.readOnlyHint))
    const overview = await call(access, 'get_overview')
    assert.match(overview.content[0].text, /第 1 晚飯店/)
    const days = await call(access, 'read_sections', { sections: ['days-1-4'] })
    assert.match(days.content[0].text, /範例城堡/)
    assert.doesNotMatch(days.content[0].text, /南丘市/)
    const format = await call(access, 'get_paste_format')
    assert.match(format.content[0].text, /GuideMap 貼上格式/)
    return { client_id, code, issued, rotated }
  }

  return { send, register, authorizePath, authorize, consent, approve, google, finish, codeFor, token, exchange, rpc, call, complete }
}
