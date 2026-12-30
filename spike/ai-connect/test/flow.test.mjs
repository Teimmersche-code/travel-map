import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { base, cimd, flow, redirect } from './flow.mjs'
import { sections, sectionIds } from '../src/itinerary.mjs'
import { parsePaste, format, sourceURL } from '../src/format.mjs'

const logs = []
const mf = new Miniflare(convertV4MiniflareOptions({
  handleStructuredLogs: ({ message }) => logs.push(message),
  modules: [{ type: 'ESModule', path: 'test/worker.mjs' }, { type: 'ESModule', path: 'dist/worker.js' }],
  modulesRoot: process.cwd(),
  compatibilityDate: '2026-12-17',
  compatibilityFlags: ['global_fetch_strictly_public'],
  kvNamespaces: ['OAUTH_KV'],
  durableObjects: { SUMMARY: { className: 'Summary', useSQLite: true } },
}))
const api = flow(mf.dispatchFetch.bind(mf))
let kv
before(async () => { kv = await mf.getKVNamespace('OAUTH_KV') })
after(() => mf.dispose())

test('CIMD、DCR、S256 與唯讀資源探索', async () => {
  const metadata = await (await api.send('/.well-known/oauth-authorization-server')).json()
  assert.equal(metadata.client_id_metadata_document_supported, true)
  assert.ok(metadata.token_endpoint_auth_methods_supported.includes('none'))
  assert.equal(metadata.registration_endpoint, base + '/register')
  assert.deepEqual(metadata.code_challenge_methods_supported, ['S256'])
  const resource = await (await api.send('/.well-known/oauth-protected-resource/mcp')).json()
  assert.deepEqual(resource.scopes_supported, ['summary:read'])
  assert.equal(resource.resource, base + '/mcp')
})

test('同意頁允許表單轉址並禁止內嵌，貼上頁限制表單來源', async () => {
  const client = (await (await api.register()).json()).client_id
  const consent = await api.authorize(client)
  assert.equal(consent.status, 200)
  const policy = consent.headers.get('Content-Security-Policy')
  assert.doesNotMatch(policy, /form-action/)
  assert.match(policy, /frame-ancestors 'none'/)
  const paste = await api.send('/paste')
  assert.match(paste.headers.get('Content-Security-Policy'), /form-action 'self'/)
})

test('停用或缺少必要設定時只開放貼上頁與其資源', async () => {
  for (const key of ['TEST_ENABLED', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'ALLOWED_EMAILS',
    'TEST_ADMIN_KEY', 'OAUTH_KV', 'SUMMARY']) {
    const options = { headers: { 'x-fixture-missing': key } }
    for (const path of ['/mcp', '/test/summary', '/register', '/authorize', '/google/callback',
      '/oauth/token', '/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource/mcp']) {
      assert.equal((await api.send(path, options)).status, 503, key + path)
    }
    for (const path of ['/paste', '/paste/page.js', '/paste/page.css', '/paste/manifest.webmanifest', '/paste/icon.png']) {
      const response = await api.send(path, options)
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('x-robots-tag'), 'noindex')
    }
  }
})

test('未登入、偽造與過期憑證不能讀取', async () => {
  for (const token of [undefined, 'forged', 'fake:fake:fake']) {
    const response = await api.rpc(token, 'tools/call', { name: 'get_overview' })
    assert.equal(response.status, 401)
    assert.match(response.headers.get('www-authenticate'), /resource_metadata=/)
    assert.doesNotMatch(await response.text(), /北灣市/)
  }
  const client = (await (await api.register()).json()).client_id
  const issued = await (await api.exchange(client, await api.codeFor(client))).json()
  const key = (await kv.list({ prefix: 'token:' })).keys[0].name
  const record = await kv.get(key, 'json')
  record.expiresAt = 1
  await kv.put(key, JSON.stringify(record))
  assert.equal((await api.rpc(issued.access_token, 'tools/list')).status, 401)
})

test('只接受固定回呼與 S256，CIMD 其他回呼也拒絕', async () => {
  const client = (await (await api.register()).json()).client_id
  for (const url of ['http://localhost:9999/callback', redirect + '/', 'https://example.invalid/']) {
    assert.equal((await api.register({ redirect_uris: [url] })).status, 400)
    assert.equal((await api.authorize(client, { redirect_uri: url })).status, 400)
    assert.equal((await api.authorize(cimd, { redirect_uri: url })).status, 400)
  }
  for (const params of [{ code_challenge: '' }, { code_challenge_method: 'plain' }, { scope: 'write' }]) {
    assert.equal((await api.authorize(client, params)).status, 400)
  }
  const code = await api.codeFor(client)
  for (const params of [{ redirect_uri: '' }, { code_verifier: '' }, { code_verifier: 'b'.repeat(64) }]) {
    assert.equal((await api.exchange(client, code, params)).status, 400)
  }
})

test('同意畫面跳脫輸入，拒絕跨瀏覽器、重複同意及取消後的登入', async () => {
  const client = (await (await api.register({ client_name: '<script>alert(1)</script>' })).json()).client_id
  const start = logs.length
  assert.equal((await api.authorize(client, { scope: 'write' })).status, 400)
  const consent = await api.consent(client)
  assert.doesNotMatch(consent.html, /<script>/)
  assert.match(consent.html, /claude.ai/)
  assert.equal((await api.approve({ ...consent, cookie: '' })).status, 400)
  const denied = await api.approve(await api.consent(client), 'deny')
  assert.match(denied.headers.get('location'), /access_denied/)
  const approved = await api.approve(await api.consent(client))
  assert.equal(approved.status, 303)
  const once = await api.consent(client)
  await api.approve(once)
  assert.equal((await api.approve(once)).status, 400)
  const entries = logs.slice(start).join('\n')
  assert.match(entries, /reason.*invalid_request/)
  assert.match(entries, /reason.*access_denied/)
  assert.match(entries, /reason.*exception/)
  assert.ok(!entries.includes(consent.handle))
})

test('Google 轉址時拒絕登入，紀錄只含步驟、原因與狀態碼', async () => {
  const client = (await (await api.register()).json()).client_id
  const login = await api.google(client, { tokenRedirect: true })
  const before = await kv.list({ prefix: 'grant:' })
  const start = logs.length
  const response = await api.finish(login)
  assert.equal(response.status, 400)
  assert.equal(response.headers.get('location'), null)
  assert.equal(await response.text(), '無法完成登入，請重新開始。')
  assert.deepEqual(await kv.list({ prefix: 'grant:' }), before)
  const entries = logs.slice(start).join('\n')
  assert.match(entries, /reason.*google_token/)
  assert.doesNotMatch(entries, /owner@example\.invalid/i)
  assert.ok(!entries.includes(login.query.get('code')))
})

test('不合格的 Google 身分、state 與瀏覽器都不建立授權', async () => {
  const client = (await (await api.register()).json()).client_id
  const grants = async () => (await kv.list({ prefix: 'grant:' })).keys.length
  const initial = await grants()
  const start = logs.length
  for (const overrides of [
    { email: 'guest@example.invalid' }, { email_verified: false }, { nonce: 'bad' },
    { iss: 'bad' }, { aud: 'bad' }, { exp: 1 }, { sub: '' },
  ]) {
    const response = await api.finish(await api.google(client, overrides))
    assert.equal(response.status, overrides.email ? 403 : 400)
    if (overrides.email) assert.equal(await response.text(), '這個帳號沒有權限')
  }
  const state = await api.google(client)
  state.query.set('state', 'wrong')
  assert.equal((await api.finish(state)).status, 400)
  assert.equal((await api.finish({ ...await api.google(client), cookie: '' })).status, 400)
  assert.equal(await grants(), initial)
  const entries = logs.slice(start).join('\n')
  assert.match(entries, /reason.*not_allowed/)
  assert.match(entries, /reason.*claims/)
  assert.match(entries, /reason.*exception/)
  assert.doesNotMatch(entries, /example\.invalid|wrong|authorization expired/i)
})

test('完整流程、授權碼重用、撤銷及失效更新', async () => {
  const { client_id, code, rotated } = await api.complete()
  const replay = await api.exchange(client_id, code)
  assert.equal((await replay.json()).error, 'invalid_grant')
  assert.equal((await api.rpc(rotated.access_token, 'tools/list')).status, 401)
  const cimdFlow = await api.complete(cimd)
  const { access_token, refresh_token } = cimdFlow.rotated
  assert.equal((await api.token({ client_id: cimd, token: refresh_token })).status, 200)
  assert.equal((await api.rpc(access_token, 'tools/list')).status, 401)
  const invalid = await api.token({ client_id: cimd, grant_type: 'refresh_token', refresh_token })
  assert.equal((await invalid.json()).error, 'invalid_grant')
  for (const { name } of (await kv.list()).keys) {
    assert.doesNotMatch(name + await kv.get(name), /owner@example|fictional-subject/i)
  }
})

test('更新憑證後重新計算 30 天閒置期限', async () => {
  const client_id = (await (await api.register()).json()).client_id
  const issued = await (await api.exchange(client_id, await api.codeFor(client_id))).json()
  const [user, grant] = issued.refresh_token.split(':')
  const key = `grant:${user}:${grant}`
  const record = await kv.get(key, 'json')
  record.expiresAt = Math.floor(Date.now() / 1000) + 86400
  await kv.put(key, JSON.stringify(record))
  const refreshed = await api.token({ client_id, grant_type: 'refresh_token', refresh_token: issued.refresh_token })
  assert.equal(refreshed.status, 200)
  const renewed = await kv.get(key, 'json')
  assert.ok(Math.abs(renewed.expiresAt - Date.now() / 1000 - 30 * 86400) < 3)
})

test('段落代號、字數、版本與精確寫入列數', async () => {
  const { rotated } = await api.complete()
  const read = async ids => (await api.call(rotated.access_token, 'read_sections', { sections: ids })).content[0].text
  const update = (body, key = 'fixture-admin') => api.send('/test/summary', {
    method: 'POST', body: JSON.stringify(body), headers: { Authorization: 'Bearer ' + key },
  })
  assert.equal((await update({ version: 2 }, 'wrong')).status, 401)
  for (const body of [{ version: 3 }, { version: 1, text: 'bad' }, { mode: 'all', saves: 21 }, { mode: 'one', saves: 0 }]) {
    assert.equal((await update(body)).status, 400)
  }
  for (const ids of [[], ['unknown'], [...sectionIds, 'cost']]) {
    const error = await api.call(rotated.access_token, 'read_sections', { sections: ids })
    assert.ok(error.isError)
    assert.match(error.content[0].text, /days-1-4/)
  }
  const overview = (await api.call(rotated.access_token, 'get_overview')).content[0].text
  for (const [id, section] of Object.entries(sections)) {
    assert.ok(section.content.length >= 800 && section.content.length <= 2000, id)
    assert.ok(overview.includes(id + '｜' + section.title + '｜' + section.content.length + ' 字'))
  }
  const others = await read(sectionIds.slice(1))
  const original = await read(['days-1-4'])
  assert.match(original, /09:00 範例城堡，停留 3 小時/)
  const switched = await (await update({ version: 2 })).json()
  assert.ok(switched.rowsWritten > 0)
  const changed = await read(['days-1-4'])
  assert.match(changed, /第 2 版/)
  assert.equal(changed.split('\n').slice(1).join('\n'), original.split('\n').slice(1).join('\n').replace('3 小時', '4 小時'))
  assert.equal((await (await update({ version: 2 })).json()).rowsWritten, 0)
  const one = await (await update({ mode: 'one', saves: 20 })).json()
  assert.equal(one.rowsWritten, 20 * switched.rowsWritten)
  assert.equal(await read(sectionIds.slice(1)), others)
  const all = await (await update({ mode: 'all', saves: 20 })).json()
  assert.equal(all.rowsWritten, 9 * one.rowsWritten)
  assert.match((await read(['days-1-4', 'transport'])), /08:30–12:45/)
  await update({ version: 1 })
})

test('貼上解析保留無法辨識的內容並限制連結', () => {
  const parsed = parsePaste(format.replaceAll('：', ' : ').replaceAll('\n', '\r\n\r\n'))
  assert.equal(parsed.entries.length, 2)
  assert.deepEqual(parsed.unknown, [])
  assert.ok(parsePaste('類型：住宿\n名稱：範例').unknown.includes('類型：住宿'))
  const extra = parsePaste(format + '\n不明：資料\n---\n名稱：缺類型\n---\n類型：缺名稱')
  assert.deepEqual(extra.unknown, ['不明：資料', '名稱：缺類型', '類型：缺名稱'])
  assert.equal(sourceURL('javascript:alert(1)'), null)
  assert.equal(sourceURL('https://example.com'), 'https://example.com/')
  assert.equal(parsePaste(format.replace('範例博物館', '<img onerror=alert(1)>')).entries[0].get('名稱'), '<img onerror=alert(1)>')
})
