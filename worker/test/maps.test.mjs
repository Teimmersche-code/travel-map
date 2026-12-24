import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { tripCreators, createMapsAuthenticator } from '../maps-auth.mjs'
import { MapsCoordinator } from '../maps-coordinator.mjs'
import { handleRequest } from '../router.mjs'

const project = 'travel-map-ba5ce'
const origin = 'http://localhost:5173'
const worker = 'https://worker.example'
const secret = 'fake-test-github-secret'
const kid = 'test-kid'
const keyPair = await crypto.subtle.generateKey({
  name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]),
  hash: 'SHA-256',
}, true, ['sign', 'verify'])
const publicKey = { ...await crypto.subtle.exportKey('jwk', keyPair.publicKey), kid, alg: 'RS256' }
const base64 = value => Buffer.from(JSON.stringify(value)).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const claims = {
  aud: project, iss: `https://securetoken.google.com/${project}`, sub: tripCreators[0],
  exp: now + 3600, iat: now - 60, auth_time: now - 120, firebase: { sign_in_provider: 'google.com' },
}
const bbox = [0.1, 0.1, 0.2, 0.2]
const map = { name: 'sample-town', label: '測試城鎮', bbox }
const build = { kind: 'build', maps: [map] }
const deletion = { kind: 'delete', names: [map.name] }

async function signedToken(overrides = {}, header = {}, corrupt = false) {
  const unsigned = `${base64({ alg: 'RS256', kid, ...header })}.${base64({ ...claims, ...overrides })}`
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey,
    new TextEncoder().encode(unsigned)))
  if (corrupt) signature[0] ^= 1
  return `${unsigned}.${Buffer.from(signature).toString('base64url')}`
}

const token = await signedToken()
const doneAt = '2026-12-23T12:00:00Z'
const keysResponse = (keys = [publicKey]) => Response.json({ keys }, { headers: { 'Cache-Control': 'public, max-age=60' } })
const prepareDone = { name: 'Prepare', status: 'completed', conclusion: 'success' }
const buildDone = { name: 'Build maps', status: 'completed', conclusion: 'failure' }

function checkFetchRedirect(redirect) {
  if (redirect !== undefined && redirect !== 'follow' && redirect !== 'manual') {
    throw new TypeError('Invalid redirect value. Use "follow" or "manual".')
  }
}

function fixture({ configured = true } = {}) {
  const data = new Map()
  const calls = []
  const runs = []
  let clock = Date.parse(doneAt)
  let nextRun = 801
  const storage = {
    async get(key) { return structuredClone(data.get(key)) },
    async put(key, value) { data.set(key, structuredClone(value)) },
  }
  const control = {
    runs, calls, data, keys: [publicKey],
    advance: milliseconds => { clock += milliseconds },
    dispatch: null, preflight: null, keyResponse: null, jobsResponse: null, logResponse: null, log: '',
  }
  async function upstream(target, options = {}) {
    checkFetchRedirect(options.redirect)
    const url = new URL(target)
    const headers = new Headers(options.headers)
    calls.push({ url, headers, method: options.method ?? 'GET', body: options.body, redirect: options.redirect })
    if (url.hostname === 'www.googleapis.com') return control.keyResponse?.() ?? keysResponse(control.keys)
    if (url.hostname === 'logs.example') return new Response(control.log)
    assert.equal(url.hostname, 'api.github.com')
    assert.equal(headers.get('Authorization'), `Bearer ${secret}`)
    assert.equal(headers.get('X-GitHub-Api-Version'), '2026-03-10')
    assert.ok(headers.get('User-Agent'))
    if (url.pathname.endsWith('/dispatches')) {
      const body = JSON.parse(options.body)
      assert.equal(body.ref, 'main')
      assert.deepEqual(Object.keys(body.inputs).sort(), ['id', 'request'])
      assert.match(body.inputs.id, /^[a-f0-9-]{36}$/)
      const run = { id: nextRun++, display_title: `maps ${body.inputs.id}`, status: 'queued', conclusion: null }
      if (control.dispatch) return control.dispatch(run)
      runs.push(run)
      return Response.json({ workflow_run_id: run.id })
    }
    if (url.pathname.endsWith('/workflows/maps.yml/runs')) {
      if (!url.searchParams.has('created') && control.preflight) return control.preflight()
      const start = (Number(url.searchParams.get('page')) - 1) * 100
      return Response.json({ total_count: runs.length, workflow_runs: runs.slice(start, start + 100) })
    }
    if (url.pathname.endsWith('/logs')) {
      return control.logResponse?.() ??
        new Response(null, { status: 302, headers: { Location: 'https://logs.example/signed-log' } })
    }
    const match = url.pathname.match(/\/runs\/(\d+)(\/jobs)?$/)
    assert.ok(match, url.pathname)
    const run = runs.find(item => item.id === Number(match[1]))
    if (!run) return new Response(null, { status: 404 })
    if (match[2]) return control.jobsResponse?.() ?? Response.json({ jobs: run.jobs ?? [] })
    return Response.json(run)
  }
  function makeCoordinator() {
    return new MapsCoordinator(storage, configured ? secret : undefined, { upstream, now: () => clock })
  }
  let coordinator = makeCoordinator()
  control.restart = () => { coordinator = makeCoordinator() }
  control.githubCalls = () => calls.filter(call => call.url.hostname === 'api.github.com')
  control.dispatches = () => control.githubCalls().filter(call => call.method === 'POST')
  control.request = async (path, { method = 'GET', input, auth = token, from = origin } = {}) => {
    const headers = new Headers({ Origin: from })
    if (auth) headers.set('Authorization', `Bearer ${auth}`)
    if (input !== undefined) headers.set('Content-Type', 'application/json')
    const body = typeof input === 'string' ? input : JSON.stringify(input)
    const response = await handleRequest(new Request(worker + path, { method, headers, body }), upstream, {
      GITHUB_MAPS_TOKEN: configured ? secret : undefined,
      MAPS_JOBS: { getByName: name => {
        assert.equal(name, 'global')
        return coordinator
      } },
    })
    const text = await response.text()
    const serialized = JSON.stringify([...response.headers]) + text
    assert.ok(!serialized.includes(secret))
    assert.ok(!serialized.includes(token))
    return { status: response.status, headers: response.headers, body: text && (
      response.headers.get('Content-Type').includes('json') ? JSON.parse(text) : text
    ) }
  }
  control.start = (input = build) => control.request('/maps/jobs', { method: 'POST', input })
  control.recent = () => control.request('/maps/job')
  return control
}

test('the Worker allowlist matches the Firestore trip creators', () => {
  const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8')
  const allowed = rules.match(/function tripCreators\(\)\s*\{\s*return\s*(\[[^\]]+\])/)
  assert.deepEqual(tripCreators, JSON.parse(allowed[1]))
})

test('both routes reject invalid and unauthorized tokens before calling GitHub', async () => {
  const failureCases = [
    [false, 401],
    [await signedToken({}, {}, true), 401],
    [await signedToken({ exp: now - 1 }), 401],
    [await signedToken({ aud: 'other-project' }), 401],
    [await signedToken({ iss: 'https://example.org' }), 401],
    [await signedToken({ iat: now + 60 }), 401],
    [await signedToken({ auth_time: now + 60 }), 401],
    [await signedToken({ sub: '' }), 401],
    [`${base64({ alg: 'none', kid })}.${base64(claims)}.`, 401],
    [await signedToken({}, { kid: 'unknown' }), 401],
    [await signedToken({ sub: 'unknown-firebase-user' }), 403],
    [await signedToken({ firebase: { sign_in_provider: 'anonymous' } }), 403],
  ]
  const fake = fixture()
  for (const [auth, expected] of failureCases) {
    const error = expected === 401 ? 'invalid_token' : 'forbidden'
    for (const [path, request] of [['/maps/job', {}], ['/maps/jobs', { method: 'POST', input: build }]]) {
      const response = await fake.request(path, { ...request, auth })
      assert.equal(response.status, expected)
      assert.deepEqual(response.body, { error })
    }
  }
  assert.equal(fake.githubCalls().length, 0)
})

test('Firebase JWK cache honors max-age and refreshes once for a new kid', async () => {
  let time = now * 1000
  let hits = 0
  const rotated = { ...publicKey, kid: 'rotated' }
  const authorize = createMapsAuthenticator(async (_url, options) => {
    checkFetchRedirect(options.redirect)
    hits++
    return keysResponse(hits === 1 ? [publicKey] : [publicKey, rotated])
  }, () => time)
  assert.equal(await authorize(`Bearer ${token}`), 200)
  assert.equal(await authorize(`Bearer ${token}`), 200)
  assert.equal(hits, 1)
  const rotatedToken = await signedToken({}, { kid: rotated.kid })
  assert.equal(await authorize(`Bearer ${rotatedToken}`), 200)
  assert.equal(hits, 2)
  time += 61_000
  assert.equal(await authorize(`Bearer ${rotatedToken}`), 200)
  assert.equal(hits, 3)
})

test('unavailable Firebase signing keys return 503 on both routes without calling GitHub', async () => {
  const fake = fixture()
  for (const keyResponse of [
    () => { throw new TypeError(secret) },
    () => new Response(secret, { status: 503 }),
    () => new Response(null, { status: 302, headers: { Location: 'https://keys.example/' } }),
    () => new Response(secret),
  ]) {
    fake.keyResponse = keyResponse
    const previousCalls = fake.calls.length
    for (const response of [await fake.recent(), await fake.start()]) {
      assert.equal(response.status, 503)
      assert.deepEqual(response.body, { error: 'auth_unavailable' })
    }
    const calls = fake.calls.slice(previousCalls)
    assert.equal(calls.length, 2)
    assert.ok(calls.every(call => call.url.hostname === 'www.googleapis.com' && call.redirect === 'manual'))
  }
  assert.equal(fake.githubCalls().length, 0)
  fake.keyResponse = null
  const recovered = await fake.recent()
  assert.equal(recovered.status, 200)
  assert.deepEqual(recovered.body, { job: null, state: null })
})

test('only the two maps routes allow their authenticated methods and preflights', async () => {
  const fake = fixture()
  const get = await fake.request('/maps/job', { method: 'OPTIONS', auth: false })
  const post = await fake.request('/maps/jobs', { method: 'OPTIONS', auth: false })
  for (const response of [get, post]) {
    assert.equal(response.status, 204)
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin)
    assert.equal(response.headers.get('Access-Control-Allow-Headers'), 'Authorization, Content-Type')
  }
  assert.equal(get.headers.get('Access-Control-Allow-Methods'), 'GET, OPTIONS')
  assert.equal(post.headers.get('Access-Control-Allow-Methods'), 'POST, OPTIONS')
  const old = await fake.request('/resolve', { method: 'OPTIONS' })
  assert.equal(old.headers.get('Access-Control-Allow-Methods'), 'GET, OPTIONS')
  assert.equal(old.headers.has('Access-Control-Allow-Headers'), false)
  assert.equal((await fake.request('/maps/jobs')).status, 405)
  assert.equal((await fake.request('/maps/job', { method: 'POST' })).status, 405)
  assert.equal((await fake.request('/maps/other')).status, 404)
  const denied = await fake.request('/maps/job', { from: 'https://other.example' })
  assert.equal(denied.status, 403)
  assert.deepEqual(denied.body, { error: 'origin_denied' })

  const many = Array.from({ length: 11 }, (_, i) => ({ ...map, name: `test-${i}` }))
  const invalid = [
    { kind: 'publish' }, { ...build, ref: 'other' }, { kind: 'build', maps: [{ ...map, file: 'extra' }] },
    { kind: 'build', maps: many }, { kind: 'build', maps: [map, map] },
    { kind: 'build', maps: [{ ...map, bbox: [0, 0, 1, 1] }] }, { kind: 'delete', names: ['../test'] },
    { kind: 'delete', names: ['same', 'same'] }, '{', ' '.repeat(16 * 1024) + JSON.stringify(build),
  ]
  for (const input of invalid) {
    const response = await fake.start(input)
    assert.equal(response.status, 400)
    assert.deepEqual(response.body, { error: 'invalid_request' })
  }
  assert.equal(fake.githubCalls().length, 0)
})

test('concurrent starts dispatch once, report progress, cache completion, and allow the next job', async () => {
  const fake = fixture()
  assert.deepEqual((await fake.recent()).body, { job: null, state: null })
  const [first, second] = await Promise.all([fake.start(), fake.start()])
  const start = first.status === 202 ? first : second
  const rejected = first.status === 409 ? first : second
  assert.equal(start.status, 202)
  assert.deepEqual(start.body.maps, [map])
  assert.equal(rejected.status, 409)
  assert.deepEqual(rejected.body, { error: 'busy', job: start.body, state: 'queued' })
  assert.equal(fake.dispatches().length, 1)

  const run = fake.runs[0]
  const listCalls = () => fake.githubCalls().filter(call => call.url.pathname.endsWith('/workflows/maps.yml/runs')).length
  const listsBeforeUpdate = listCalls()
  run.status = 'in_progress'
  run.jobs = [{ id: 901, steps: [prepareDone, { name: 'Download map data', status: 'in_progress' }] }]
  const update = await fake.recent()
  assert.equal(update.body.state, 'running')
  assert.deepEqual(update.body.job.step, { key: 'download', index: 2, count: 5 })
  assert.deepEqual((await fake.start()).body, { error: 'busy', job: update.body.job, state: 'running' })
  run.status = 'completed'
  run.conclusion = 'success'
  run.updated_at = doneAt
  const finished = await fake.recent()
  assert.equal(finished.body.state, 'succeeded')
  assert.equal(finished.body.job.finishedAt, '2026-12-23T12:00:00.000Z')
  assert.deepEqual(finished.body.job.maps, [map])
  assert.equal(listCalls(), listsBeforeUpdate)
  fake.restart()
  assert.deepEqual((await fake.recent()).body, finished.body)
  assert.equal(listCalls(), listsBeforeUpdate + 1)

  const next = await fake.start(deletion)
  assert.equal(next.status, 202)
  assert.deepEqual(next.body.maps, [{ name: map.name, label: map.name }])
  assert.equal(fake.dispatches().length, 2)
})

test('jobs persisted before bbox was added are returned as stored', async () => {
  const fake = fixture()
  await fake.start()
  const saved = fake.data.get('maps-job')
  delete saved.latest.job.maps[0].bbox
  fake.data.set('maps-job', saved)
  fake.restart()
  assert.deepEqual((await fake.recent()).body.job.maps, [{ name: map.name, label: map.label }])
})

test('manual queued and running workflows block dispatch without replacing the last Worker job', async () => {
  const fake = fixture()
  await fake.start()
  Object.assign(fake.runs[0], { status: 'completed', conclusion: 'success', updated_at: doneAt })
  const previous = (await fake.recent()).body
  const manual = { id: 18, status: 'pending', display_title: 'maps manual' }
  fake.runs.push(manual)
  for (const [status, state] of [['pending', 'queued'], ['in_progress', 'running']]) {
    manual.status = status
    const rejected = await fake.start()
    assert.equal(rejected.status, 409)
    assert.deepEqual(rejected.body, { error: 'busy', job: null, state })
    assert.deepEqual((await fake.recent()).body, { job: null, state })
  }
  manual.status = 'completed'
  assert.deepEqual((await fake.recent()).body, previous)
  const saved = structuredClone(fake.data.get('maps-job'))
  fake.preflight = () => new Response(secret, { status: 503 })
  const unavailable = await fake.recent()
  assert.equal(unavailable.status, 503)
  assert.deepEqual(unavailable.body, { error: 'github_unavailable' })
  assert.deepEqual(fake.data.get('maps-job'), saved)
  assert.equal(fake.dispatches().length, 1)
})

test('an older waiting manual workflow still blocks dispatch after a full page of completed runs', async () => {
  const fake = fixture()
  fake.runs.push(...Array.from({ length: 100 }, (_, index) => ({ id: index + 1, status: 'completed' })))
  fake.runs.push({ id: 101, status: 'waiting' })
  const rejected = await fake.start()
  assert.equal(rejected.status, 409)
  assert.deepEqual(rejected.body, { error: 'busy', job: null, state: 'queued' })
  assert.equal(fake.dispatches().length, 0)
})

test('ambiguous dispatch survives restart, is never resent, and is found by UUID', async () => {
  for (const dispatchResult of ['timeout', 'legacy']) {
    const fake = fixture()
    let accepted
    fake.dispatch = run => {
      accepted = run
      if (dispatchResult === 'timeout') throw new DOMException('simulated timeout', 'TimeoutError')
      return new Response(null, { status: 204 })
    }
    const first = await fake.start()
    assert.equal(first.status, 202)
    fake.restart()
    assert.deepEqual((await fake.start()).body, { error: 'busy', job: first.body, state: 'queued' })
    fake.runs.push({ ...accepted, status: 'in_progress' })
    assert.equal((await fake.recent()).body.state, 'running')
    assert.equal(fake.dispatches().length, 1)
  }
})

test('a missing ambiguous dispatch fails at two minutes and permits a fresh UUID', async () => {
  const fake = fixture()
  fake.dispatch = () => { throw new DOMException('simulated timeout', 'TimeoutError') }
  const started = await fake.start()
  fake.advance(119_999)
  assert.equal((await fake.start()).status, 409)
  fake.advance(1)
  const failed = await fake.recent()
  assert.equal(failed.body.state, 'failed')
  assert.deepEqual(failed.body.job.error, { code: 'failed' })
  assert.equal(fake.dispatches().length, 1)
  fake.dispatch = null
  const next = await fake.start()
  assert.equal(next.status, 202)
  assert.notEqual(next.body.id, started.body.id)
})

test('a dispatch server error returns 503 while its uncertain job blocks a retry', async () => {
  const fake = fixture()
  fake.dispatch = () => Response.json({ message: secret }, { status: 502 })
  const failed = await fake.start()
  assert.equal(failed.status, 503)
  assert.deepEqual(failed.body, { error: 'github_unavailable' })
  const next = await fake.start()
  assert.equal(next.status, 409)
  assert.equal(next.body.job.state, 'queued')
  assert.equal(fake.dispatches().length, 1)
})

for (const missing of ['run', 'jobs']) {
  test(`a missing ${missing} preserves progress for two minutes, then fails and permits a new job`, async () => {
    const fake = fixture()
    await fake.start()
    const run = fake.runs[0]
    Object.assign(run, { status: 'in_progress', jobs: [{ id: 901, steps: [prepareDone] }] })
    const previous = (await fake.recent()).body
    assert.equal(previous.state, 'running')
    if (missing === 'run') {
      fake.runs.length = 0
    } else {
      Object.assign(run, { status: 'completed', conclusion: 'failure' })
      fake.jobsResponse = () => new Response(secret, { status: 404 })
    }
    fake.advance(119_999)
    const calls = fake.githubCalls().length
    assert.deepEqual((await fake.recent()).body, previous)
    const busy = await fake.start()
    assert.equal(busy.status, 409)
    assert.deepEqual(busy.body, { error: 'busy', job: previous.job, state: 'running' })
    assert.ok(fake.githubCalls().slice(calls).every(call => !call.url.pathname.endsWith('/workflows/maps.yml/runs')))
    assert.equal(fake.dispatches().length, 1)

    fake.advance(1)
    const failed = await fake.recent()
    assert.equal(failed.status, 200)
    assert.deepEqual(failed.body, { state: 'failed', job: {
      ...previous.job, state: 'failed', finishedAt: '2026-12-23T12:02:00.000Z', error: { code: 'failed' },
    } })
    assert.ok(fake.githubCalls().slice(calls).some(call => call.url.pathname.endsWith('/workflows/maps.yml/runs')))
    const callsAfterFailure = fake.githubCalls().length
    fake.restart()
    assert.deepEqual((await fake.recent()).body, failed.body)
    assert.equal(fake.githubCalls().length, callsAfterFailure + 1)
    assert.equal((await fake.start()).status, 202)
    assert.equal(fake.dispatches().length, 2)
  })
}

test('a missing run with an unavailable workflow list leaves the tracked job unchanged', async () => {
  const fake = fixture()
  await fake.start()
  const snapshot = structuredClone(fake.data.get('maps-job'))
  fake.runs.length = 0
  fake.advance(120_001)
  for (const [status, error] of [[404, 'token_invalid'], [502, 'github_unavailable']]) {
    fake.preflight = () => new Response(secret, { status })
    for (const response of [await fake.recent(), await fake.start()]) {
      assert.equal(response.status, 503)
      assert.deepEqual(response.body, { error })
    }
    assert.deepEqual(fake.data.get('maps-job'), snapshot)
    assert.equal(fake.dispatches().length, 1)
  }
})

test('missing secret and GitHub permission, outage and rate-limit errors do not expose credentials', async () => {
  const noSecret = fixture({ configured: false })
  const response = await noSecret.start()
  assert.equal(response.status, 503)
  assert.deepEqual(response.body, { error: 'not_configured' })
  assert.equal(noSecret.githubCalls().length, 0)
  for (const [status, headers, error] of [
    [401, {}, 'token_invalid'], [403, {}, 'token_invalid'], [404, {}, 'token_invalid'],
    [403, { 'X-RateLimit-Remaining': '0' }, 'github_unavailable'], [429, {}, 'github_unavailable'],
    [500, {}, 'github_unavailable'],
  ]) {
    const fake = fixture()
    fake.preflight = () => Response.json({ message: secret }, { status, headers })
    const failure = await fake.start()
    assert.equal(failure.status, 503)
    assert.deepEqual(failure.body, { error })
    assert.equal(fake.dispatches().length, 0)
  }
  const fake = fixture()
  fake.preflight = () => { throw new Error(secret) }
  assert.deepEqual((await fake.start()).body, { error: 'github_unavailable' })
  assert.equal(fake.dispatches().length, 0)

  const missingDispatch = fixture()
  missingDispatch.dispatch = () => new Response(secret, { status: 404 })
  const failure = await missingDispatch.start()
  assert.equal(failure.status, 503)
  assert.deepEqual(failure.body, { error: 'token_invalid' })
  assert.deepEqual((await missingDispatch.recent()).body, { job: null, state: null })
})

test('job failure results are cached and redirected log downloads have no authorization header', async () => {
  for (const [log, error] of [
    [{ error: 'too_large', name: map.name, sizeBytes: 100_000_001 }, { code: 'too_large', name: map.name, sizeBytes: 100_000_001 }],
    [{ error: 'name_conflict', name: map.name }, { code: 'name_conflict', name: map.name }],
    [{ error: 'failed', raw: secret }, { code: 'failed' }],
    [{ error: 'name_conflict', name: secret }, { code: 'failed' }],
  ]) {
    const fake = fixture()
    await fake.start()
    fake.log = `2026-12-23T00:00:00Z raw text ${secret}\n2026-12-23T00:00:01Z MAPS_RESULT ${JSON.stringify(log)}\n`
    Object.assign(fake.runs[0], {
      status: 'completed', conclusion: 'failure', updated_at: doneAt,
      jobs: [{ id: 998, conclusion: 'failure', steps: [prepareDone, buildDone] }],
    })
    const failed = await fake.recent()
    assert.equal(failed.status, 200)
    assert.equal(failed.body.state, 'failed')
    assert.deepEqual(failed.body.job.error, error)
    const redirect = fake.calls.find(call => call.url.hostname === 'logs.example')
    assert.ok(redirect)
    assert.equal(redirect.redirect, 'manual')
    assert.equal(redirect.headers.has('Authorization'), false)
    const calls = fake.calls.length
    assert.deepEqual((await fake.recent()).body, failed.body)
    assert.equal(fake.calls.length, calls + 1)
  }
})

test('a missing job log ends the job and permits a new job', async () => {
  const fake = fixture()
  await fake.start()
  Object.assign(fake.runs[0], {
    status: 'completed', conclusion: 'failure', updated_at: doneAt,
    jobs: [{ id: 998, conclusion: 'failure', steps: [prepareDone, buildDone] }],
  })
  fake.logResponse = () => new Response(secret, { status: 404 })
  const failed = await fake.recent()
  assert.equal(failed.status, 200)
  assert.equal(failed.body.state, 'failed')
  assert.deepEqual(failed.body.job.error, { code: 'failed' })
  const calls = fake.githubCalls().length
  assert.deepEqual((await fake.recent()).body, failed.body)
  assert.equal(fake.githubCalls().length, calls + 1)
  assert.equal((await fake.start()).status, 202)
})

test('a job log rejected with 401 or 403 still returns token_invalid', async () => {
  const fake = fixture()
  await fake.start()
  Object.assign(fake.runs[0], {
    status: 'completed', conclusion: 'failure', updated_at: doneAt,
    jobs: [{ id: 998, conclusion: 'failure', steps: [prepareDone, buildDone] }],
  })
  for (const status of [401, 403]) {
    fake.logResponse = () => new Response(secret, { status })
    const response = await fake.recent()
    assert.equal(response.status, 503)
    assert.deepEqual(response.body, { error: 'token_invalid' })
  }
  assert.equal(fake.dispatches().length, 1)
})

test('failure before any step ran yields the quota estimate and stores the upstream statuses', async () => {
  const fake = fixture()
  await fake.start()
  Object.assign(fake.runs[0], {
    status: 'completed', conclusion: 'failure', updated_at: doneAt,
    jobs: [{ id: 999, status: 'completed', conclusion: 'failure', steps: [] }],
  })
  const response = await fake.recent()
  assert.equal(response.status, 200)
  assert.deepEqual(response.body.job.error, { code: 'minutes_exhausted', resetsAt: '2027-01-01T00:00:00.000Z' })
  assert.equal(fake.data.get('maps-job').quotaEvidence.run.conclusion, 'failure')
  assert.equal(fake.calls.some(call => call.url.pathname.endsWith('/logs')), false)
  assert.equal(Object.hasOwn(response.body, 'quotaEvidence'), false)
})
