import assert from 'node:assert/strict'
import test from 'node:test'
import { allocateMapNames, mapNamingPoint, mapSlug, resolveMapTitles } from '../src/offline/map-names.ts'
import { failedMapBounds, jobForTrip, mapJobClient, mapJobMessage, rememberTooLarge, retryLabel,
  watchMapJob } from '../src/offline/map-jobs.ts'
import { downloadFailure, downloadFailureMessage } from '../src/offline/download-status.ts'
import { keepScreenAwake } from '../src/offline/wake-lock.ts'
import { mapFile } from '../src/offline/regions.ts'
import { formatDate } from '../src/ui/date-label.ts'

const bbox = [0, 0, 0.1, 0.1]
const file = (name, label) => ({ name, label, file: mapFile(name), bbox, sizeBytes: 5, builtAt: '2026-12-23T12:00:00Z' })
const map = { name: 'test-town', label: '測試地圖', bbox }
const job = { id: 'mock-job', kind: 'build', maps: [map], state: 'queued',
  requestedAt: '2026-12-23T12:00:00Z', finishedAt: null, step: { key: 'prepare', index: 1, count: 5 }, error: null }
const request = { kind: 'build', maps: [map] }
const ready = async () => []

function mockStorage(t) {
  const values = new Map()
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    get length() { return values.size },
    key: index => [...values.keys()][index],
  } })
  t.after(() => { if (original) Object.defineProperty(globalThis, 'localStorage', original); else delete globalThis.localStorage })
}

test('map names transliterate and reserve all existing names, including deleted maps still in use', () => {
  assert.equal(mapSlug('Żółć, Ærø & Groß', 'xx'), 'zolc-aero-gross')
  assert.equal(mapSlug('星港', 'XX'), 'map-xx')
  assert.equal(mapSlug('星港', ''), 'map')
  assert.equal(mapSlug('abc-'.repeat(10), '').length, 35)
  const titles = Array.from({ length: 2 }, () => ({ label: '星港', english: 'Star Port', country: '' }))
  assert.deepEqual(allocateMapNames(titles, [file('star-port', '星港')], [file('star-port-2', '行程改名')],
    [file('star-port-3', '手機舊檔')]), [{ name: 'star-port-4', label: '星港 2' }, { name: 'star-port-5', label: '星港 3' }])
  const long = { label: '城'.repeat(40), english: 'a'.repeat(36), country: '' }
  const [first, second] = allocateMapNames([long, long], [], [], [])
  assert.equal(first.name.length, 36)
  assert.equal(second.name.length, 36)
  assert.equal(second.name.slice(-2), '-2')
  assert.equal(second.label.length, 40)
  assert.equal(second.label.slice(-2), ' 2')
})

test('naming uses the nearest rounded point, queries sequentially, retries busy once and caches separately', async t => {
  mockStorage(t)
  const nearest = { id: 'b', lat: 0.0512, lng: 0.0517 }
  const group = { bbox, places: [{ id: 'a', lat: 0.027, lng: 0.027 }, nearest] }
  const other = { bbox, places: [{ id: 'c', lat: 0.0642, lng: 0.067 }] }
  assert.equal(mapNamingPoint(group), nearest)
  const calls = []
  let waiting = 0
  const options = { online: true, pause: async () => {}, request: async input => {
    assert.equal(++waiting, 1)
    const url = new URL(input)
    assert.equal(url.pathname, '/nominatim/reverse')
    assert.equal(url.searchParams.get('zoom'), '10')
    assert.equal(url.searchParams.get('namedetails'), '1')
    assert.equal(url.searchParams.get('addressdetails'), '1')
    assert.equal(url.searchParams.get('accept-language'), 'en')
    calls.push([url.searchParams.get('lat'), url.searchParams.get('lon')])
    await Promise.resolve()
    waiting--
    return calls.length === 1 ? Response.json({ error: 'busy' }, { status: 429 }) :
      Response.json({ name: 'Star Port', namedetails: { 'name:zh': '星湾', name: 'Fictional Port' }, address: { country_code: 'xx' } })
  } }
  const signal = new AbortController().signal
  const results = await Promise.all([resolveMapTitles([group], signal, options), resolveMapTitles([other], signal, options)])
  assert.deepEqual(calls, [['0.051', '0.052'], ['0.051', '0.052'], ['0.064', '0.067']])
  assert.deepEqual(results[0], [{ english: 'Star Port', country: 'xx', label: '星灣' }])
  assert.deepEqual(await resolveMapTitles([group], signal, options), results[0])
  assert.equal(calls.length, 3)
  assert.ok(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).every(key => key.startsWith('travel-map/map-titles/')))

  const newGroup = { bbox, places: [{ id: 'd', lat: 0.066, lng: 0.067 }] }
  assert.deepEqual(await resolveMapTitles([group, newGroup], signal, { ...options, online: false,
    request: async () => assert.fail('An offline naming lookup must only read the cache'),
  }), [results[0][0], undefined])
  let tries = 0
  const [fallback] = await resolveMapTitles([newGroup], signal, { ...options, request: async () => {
    tries++
    return Response.json({ error: 'busy' }, { status: 429 })
  } })
  assert.equal(tries, 2)
  assert.equal(fallback.label, '地圖')
  const controller = new AbortController()
  await assert.rejects(resolveMapTitles([newGroup], controller.signal, { ...options, request: async () => {
    controller.abort()
    return Response.json({ name: 'Star Port' })
  } }), { name: 'AbortError' })
})

test('job ownership recognizes covered missing places, rebuilds, old responses and delete jobs', t => {
  mockStorage(t)
  const own = { id: 'a', lng: 0.05, lat: 0.05 }
  const other = { id: 'b', lng: 0.5, lat: 0.5 }
  assert.equal(jobForTrip({ job, state: 'queued' }, [], [own]), 'trip')
  assert.equal(jobForTrip({ job, state: 'queued' }, [], [other]), 'other')
  const old = { ...job, maps: [{ name: map.name, label: map.label }] }
  assert.equal(jobForTrip({ job: old, state: 'queued' }, [], [own]), 'other')
  assert.equal(jobForTrip({ job: old, state: 'queued' }, [file(map.name)], []), 'trip')
  assert.equal(jobForTrip({ job: { ...old, kind: 'delete' }, state: 'queued' }, [file(map.name)], []), 'processing')
  assert.equal(jobForTrip({ job: null, state: 'running' }, [], []), 'processing')
  assert.equal(jobForTrip({ job: null, state: null }, [], []), 'none')
  const failed = { ...job, state: 'failed', error: { code: 'too_large', name: map.name, sizeBytes: 100_000_001 } }
  assert.equal(retryLabel(bbox, failed), map.label)
  assert.equal(retryLabel([0, 0, 0.2, 0.2], failed), undefined)
  assert.equal(rememberTooLarge(failed, [file(map.name)]), undefined)
  assert.deepEqual(rememberTooLarge(failed, []), bbox)
  assert.deepEqual(rememberTooLarge(failed, []), bbox)
  assert.deepEqual(failedMapBounds(), [bbox])
  assert.equal(rememberTooLarge({ ...failed, maps: old.maps }, []), undefined)
})

test('job client loads and recalculates fresh, refreshes token once, and handles busy without another request', async () => {
  const calls = []
  const host = [file('already-built', '星港')]
  const client = mapJobClient(async refresh => { calls.push(refresh); return refresh ? 'mock-new' : 'mock-old' }, {
    loadFresh: async () => { calls.push('manifest'); return host },
    request: async (url, init) => {
      assert.equal(new URL(url).pathname, '/maps/jobs')
      assert.deepEqual(JSON.parse(init.body), request)
      const auth = init.headers.get('Authorization')
      calls.push(auth)
      return auth === 'Bearer mock-old' ? Response.json({ error: 'invalid_token' }, { status: 401 }) :
        Response.json({ error: 'busy', job: null, state: 'running' }, { status: 409 })
    },
  })
  const result = await client.submit(current => { calls.push('recalculate'); assert.equal(current, host); return request })
  assert.deepEqual(result, { outcome: 'busy', job: null, state: 'running' })
  assert.deepEqual(calls, ['manifest', 'recalculate', false, 'Bearer mock-old', true, 'Bearer mock-new'])
  const noManifest = mapJobClient(async () => assert.fail('No token needed'), {
    loadFresh: async () => { throw new Error('無法讀取伺服器地圖清單。') }, request: async () => assert.fail('No request allowed'),
  })
  await assert.rejects(noManifest.submit(() => request), /無法讀取/)
})

test('after an uncertain submit the client checks status once and keeps names and bounds out of diagnostics', async () => {
  const methods = [], reports = []
  const failed = { ...job, state: 'failed', error: { code: 'too_large', name: map.name, bbox, sizeBytes: 101_000_000 } }
  const client = mapJobClient(async () => 'mock-token', { loadFresh: ready, report: event => reports.push(event),
    request: async (url, init) => {
      methods.push([new URL(url).pathname, init.method])
      if (init.method === 'POST') throw new DOMException('mock timeout', 'TimeoutError')
      return Response.json({ job: failed, state: failed.state })
    },
  })
  assert.deepEqual(await client.submit(() => request), { outcome: 'uncertain', state: 'failed', job: failed })
  assert.deepEqual(methods, [['/maps/jobs', 'POST'], ['/maps/job', 'GET']])
  assert.deepEqual(reports, [{ code: 'timeout', status: 0 }, { code: 'too_large', status: undefined, sizeBytes: 101_000_000 }])
})

test('job status polls only while active and in front, and checks immediately on return', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const visibility = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  let state = 'running'
  const observed = []
  const stop = watchMapJob(async () => ({ job, state }), next => observed.push(next.state), { visibility })
  await Promise.resolve()
  assert.deepEqual(observed, ['running'])
  t.mock.timers.tick(29_999)
  await Promise.resolve()
  assert.equal(observed.length, 1)
  t.mock.timers.tick(1)
  await Promise.resolve()
  assert.equal(observed.length, 2)
  visibility.visibilityState = 'hidden'
  visibility.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(60_000)
  await Promise.resolve()
  assert.equal(observed.length, 2)
  state = 'succeeded'
  visibility.visibilityState = 'visible'
  visibility.dispatchEvent(new Event('visibilitychange'))
  await Promise.resolve()
  t.mock.timers.tick(60_000)
  await Promise.resolve()
  assert.deepEqual(observed, ['running', 'running', 'succeeded'])
  stop()
})

test('an external workflow blocks packaging until polling reports it has ended', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const visibility = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const replies = [{ job: null, state: 'queued' }, { job: null, state: 'running' }, { job: null, state: null }]
  const observed = []
  let checks = 0
  let deliver
  const client = mapJobClient(async () => 'mock-token', { request: async (url, init) => {
    assert.equal(new URL(url).pathname, '/maps/job')
    assert.equal(init.method, 'GET')
    return Response.json(replies.shift())
  } })
  const stop = watchMapJob(signal => { checks++; return client.status(signal) }, status => {
    assert.ok(!(status instanceof Error))
    observed.push(jobForTrip(status, [], []))
    deliver()
  }, { visibility })
  t.after(stop)
  await new Promise(resolve => { deliver = resolve })
  for (let check = 0; check < 2; check++) {
    t.mock.timers.tick(29_999)
    assert.equal(checks, check + 1)
    await new Promise(resolve => { deliver = resolve; t.mock.timers.tick(1) })
  }
  t.mock.timers.tick(30_000)
  assert.equal(checks, 3)
  assert.deepEqual(observed, ['processing', 'processing', 'none'])
  assert.equal(replies.length, 0)
})

test('delete jobs poll every ten seconds from submission until they finish', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const visibility = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const deletion = { ...job, kind: 'delete' }
  let state = 'running'
  let checks = 0
  const observed = []
  const stop = watchMapJob(async () => {
    checks++
    return { job: { ...deletion, state }, state }
  }, next => observed.push(next.state), { visibility, initial: { job: deletion, state: 'queued' } })
  t.after(stop)

  for (const next of ['running', 'succeeded']) {
    state = next
    t.mock.timers.tick(9_999)
    assert.equal(checks, observed.length)
    t.mock.timers.tick(1)
    await Promise.resolve()
    assert.equal(observed.at(-1), state)
  }
  t.mock.timers.tick(60_000)
  assert.equal(checks, 2)
  assert.deepEqual(observed, ['running', 'succeeded'])
})

test('job failure text follows specific service errors and uses the device date for quota resets', () => {
  const resetsAt = '2027-01-01T00:00:00Z'
  assert.equal(mapJobMessage({ code: 'minutes_exhausted', resetsAt }), `本月打包時間已用完，${formatDate(new Date(resetsAt))}恢復`)
  for (const code of ['token_invalid', 'not_configured']) assert.equal(mapJobMessage({ code }, 503), '打包服務的鑰匙失效，請依操作手冊更換')
  for (const code of ['network', 'timeout']) assert.equal(mapJobMessage({ code }), '暫時連不上打包服務，請稍後重試')
  assert.equal(mapJobMessage({ code: 'github_unavailable' }, 503), '暫時連不上打包服務，請稍後重試')
  assert.equal(mapJobMessage({ code: 'too_large' }), '地圖太大，重試會分成兩張')
  assert.equal(mapJobMessage({ code: 'too_large' }, undefined, true), '新版地圖太大，無法取代；舊地圖仍可使用')
  assert.equal(mapJobMessage({ code: 'name_conflict' }), '打包失敗，請稍後重試')
  assert.equal(mapJobMessage({ code: 'name_conflict' }, undefined, true), '重新打包失敗，舊地圖仍可使用')
})

test('token connectivity failures do not call the worker or check for a submitted job', async () => {
  let requests = 0
  let tokens = 0
  const client = mapJobClient(async () => {
    tokens++
    throw Object.assign(new Error('mock offline token refresh'), { code: 'auth/network-request-failed' })
  }, { loadFresh: ready, request: async () => { requests++; return Response.json(null) } })
  const message = '暫時連不上打包服務，請稍後重試'
  await assert.rejects(client.status(), { message })
  await assert.rejects(client.submit(() => request), { message })
  assert.equal(tokens, 2)
  assert.equal(requests, 0)
})

test('download errors distinguish connectivity, status codes, space and companion text', () => {
  for (const [facts, kind, message] of [
    [{ online: false }, 'interrupted', '下載中斷，有網路時按繼續下載'],
    [{ online: true, received: 1 }, 'interrupted', '下載中斷，有網路時按繼續下載'],
    [{ online: true, mismatch: true }, 'interrupted', '下載中斷，有網路時按繼續下載'],
    [{ online: true, aborted: true }, 'interrupted', '下載中斷，有網路時按繼續下載'],
    [{ online: true, status: 404 }, 'removed', '這張地圖已從主機刪除'],
    [{ online: true, status: 509 }, 'quota', '本月下載額度已用完，下個月初恢復'],
    [{ online: true, status: 503 }, 'host', '地圖主機暫時無法下載，請稍後再試。若一直失敗，可能是本月額度已用完，下個月初恢復'],
    [{ online: true, fetchFailed: true }, 'host', '地圖主機暫時無法下載，請稍後再試。若一直失敗，可能是本月額度已用完，下個月初恢復'],
    [{ online: true }, 'interrupted', '下載中斷，有網路時按繼續下載'],
    [{ online: true, neededBytes: 2_000_000 }, 'space', '裝置空間不足，還需要約 2 MB'],
  ]) {
    const failure = downloadFailure(facts)
    assert.equal(failure.kind, kind)
    assert.equal(downloadFailureMessage(failure), message)
    assert.equal(downloadFailureMessage(failure, true), message + (kind === 'host' || kind === 'quota' ? '。請告知行程擁有者' : ''))
  }
})

test('screen lock is reacquired in the foreground and released even if the request resolves after cleanup', async () => {
  const visibility = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const locks = []
  const wakeLock = { request: async () => {
    const lock = { released: false, async release() { this.released = true } }
    locks.push(lock)
    return lock
  } }
  const release = keepScreenAwake({ visibility, wakeLock })
  await Promise.resolve()
  assert.equal(locks.length, 1)
  visibility.visibilityState = 'hidden'
  await locks[0].release()
  visibility.dispatchEvent(new Event('visibilitychange'))
  visibility.visibilityState = 'visible'
  visibility.dispatchEvent(new Event('visibilitychange'))
  assert.equal(locks.length, 2)
  release()
  await Promise.resolve()
  assert.equal(locks[1].released, true)
})
