import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { NominatimQueue } from '../queue.mjs'
import { handleRequest } from '../router.mjs'

const origin = 'https://travel-map-ba5ce.web.app'
const search = '/nominatim/search?q='
const reverse = '/nominatim/reverse?lat=47.8&lon=13.0'
const day = 86_400_000

function fixture(t, { clock, upstream } = {}) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const sql = {
    exec(statement, ...values) {
      const rows = db.prepare(statement).all(...values)
      rows.one = () => {
        assert.equal(rows.length, 1)
        return rows[0]
      }
      return rows
    }
  }
  const calls = []
  const options = {
    ...clock,
    upstream(url, init) {
      assert.equal(this, undefined, 'workerd fetch must be called as a standalone function')
      calls.push({ url: new URL(url), init, time: (clock?.now ?? Date.now)() })
      if (upstream) return upstream(url, init)
      return Response.json(new URL(url).pathname.endsWith('/search') ? [] : { lat: '47.8' })
    }
  }
  let queue = new NominatimQueue(sql, options)
  const env = { NOMINATIM: { getByName(name) { assert.equal(name, 'global'); return queue } } }
  function get(path, from = origin, method = 'GET') {
    const request = new Request('https://worker.example' + path, { headers: { Origin: from }, method })
    return handleRequest(request, () => assert.fail('unexpected shortlink fetch'), env)
  }
  return { calls, env, get, db, restart() { queue = new NominatimQueue(sql, options) } }
}

async function expectError(response, status, error) {
  assert.equal(response.status, status)
  assert.deepEqual(await response.json(), { error })
}

test('concurrent search and reverse calls use the same dispatch clock', async t => {
  const { get, calls } = fixture(t)
  const responses = await Promise.all([get(search + 'A'), get(reverse), get(search + 'B')])
  for (const response of responses) assert.equal(response.status, 200)
  assert.equal(calls.length, 3)
  for (let i = 1; i < calls.length; i++) assert.ok(calls[i].time - calls[i - 1].time >= 1000)
})

test('reserves before waiting, rejects excess work, rechecks dispatch spacing after delayed timers', async t => {
  let time = 0
  let sleepers = []
  const clock = { now: () => time, wait: () => new Promise(resolve => sleepers.push(resolve)) }
  const { get, calls } = fixture(t, { clock })
  const waiting = Array.from({ length: 5 }, (_, i) => get(search + i))
  await expectError(await get(search + 'sixth'), 429, 'busy')
  assert.equal(calls.length, 1)
  for (time of [2200, 3300, 4400, 5500]) {
    const ready = sleepers
    sleepers = []
    ready.forEach(resolve => resolve())
    await new Promise(resolve => setImmediate(resolve))
  }
  const results = await Promise.all(waiting)
  assert.deepEqual(calls.map(call => call.time), [0, 2200, 3300, 4400])
  assert.deepEqual(results.map(result => result.status), [200, 200, 200, 200, 429])
})

test('normalizes and shares results for 30 days without consuming slots or daily quota', async t => {
  let time = 0
  const clock = { now: () => time, wait: async ms => { time += ms } }
  const { get, calls, db, restart } = fixture(t, { clock })
  const first = '/nominatim/search?limit=5&q=%20Fixture+++Station%20'
  const same = search + 'fixture%20station&limit=5'
  const responses = await Promise.all([get(first), get(same)])
  assert.deepEqual(responses.map(response => response.status), [200, 200])
  restart()
  assert.equal((await get(same)).status, 200)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url.searchParams.get('q'), 'Fixture Station')
  assert.equal(db.prepare('SELECT count FROM quota').get().count, 1)
  assert.equal((await get(search + 'other')).status, 200)
  assert.equal(calls[1].time, 1100)
  time = 30 * day - 1
  assert.equal((await get(first)).status, 200)
  assert.equal(calls.length, 2)
  time++
  assert.equal((await get(same)).status, 200)
  assert.equal(calls.length, 3)
})

test('country scope and extra tags distinguish cache entries and invalid scopes never dispatch', async t => {
  let time = 0
  const { get, calls } = fixture(t, { clock: { now: () => time, wait: async ms => { time += ms } } })
  const query = search + 'Fixture'
  for (const suffix of ['', '&extratags=1', '&extratags=1&countrycodes=at,de', '&countrycodes=at,de&extratags=1']) {
    assert.equal((await get(query + suffix)).status, 200)
  }
  assert.equal(calls.length, 3)
  assert.equal(calls[2].url.searchParams.get('countrycodes'), 'at,de')
  assert.equal(calls[2].url.searchParams.get('extratags'), '1')
  for (const invalid of ['', 'de,', 'a1', 'de,,at', 'xyz', Array(11).fill('at').join(',')]) {
    assert.equal((await get(query + '&countrycodes=' + invalid)).status, 400)
  }
  assert.equal(calls.length, 3)
})

test('counts real dispatches by UTC day, serves cached results after the daily limit', async t => {
  let time = day - 1400
  const clock = { now: () => time, wait: async ms => { time += ms } }
  const { get, calls, db, restart } = fixture(t, { clock })
  db.prepare("UPDATE quota SET day = '1970-01-01', count = 999").run()
  assert.equal((await get(search + 'last')).status, 200)
  restart()
  await expectError(await get(search + 'full'), 429, 'daily_limit')
  assert.equal((await get(search + 'last')).status, 200)
  assert.equal(calls.length, 1)
  time = day
  assert.equal((await get(reverse)).status, 200)
  assert.equal(db.prepare('SELECT count FROM quota').get().count, 1)
})

test('honors dashboard overrides, identification headers, fixed format and preflight', async t => {
  const { get, calls, env } = fixture(t)
  const response = await get(reverse)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin)
  assert.equal(calls[0].url.origin, 'https://nominatim.openstreetmap.org')
  assert.equal(calls[0].url.pathname, '/reverse')
  assert.equal(calls[0].url.searchParams.get('format'), 'jsonv2')
  assert.deepEqual(calls[0].init.headers, {
    'User-Agent': 'travel-map/0.1.0 (+https://github.com/Teimmersche-code/travel-map)',
    Referer: origin + '/'
  })
  assert.equal(calls[0].init.redirect, 'manual')
  env.NOMINATIM_ENABLED = 'false'
  await expectError(await get(reverse), 503, 'disabled')
  assert.equal(calls.length, 1)
  env.NOMINATIM_ENABLED = 'true'
  env.NOMINATIM_BASE_URL = 'https://geocoder.example/api'
  assert.equal((await get(reverse, 'http://localhost:5173', 'OPTIONS')).status, 204)
  assert.equal((await get(reverse)).status, 200)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].url.pathname, '/api/reverse')
  assert.equal(calls[1].url.hostname, 'geocoder.example')
})

test('rejects unknown routes, disallowed or repeated parameters, invalid limits and origins', async t => {
  const { get, calls } = fixture(t)
  for (const path of ['/nominatim/lookup', '/search', '/nominatim/search/']) assert.equal((await get(path)).status, 404)
  for (const path of [search + 'a&format=xml', search + 'a&lat=1', search + 'a&q=b', search + 'a&limit=11',
    search + 'a&limit=0', search + '%20', reverse + '&q=a', '/nominatim/reverse?lat=91&lon=0']) {
    assert.equal((await get(path)).status, 400, path)
  }
  assert.equal((await get(reverse, origin, 'POST')).status, 405)
  for (const from of ['', origin + '.example']) {
    const response = await get(reverse, from)
    assert.equal(response.status, 403)
    assert.equal(response.headers.has('Access-Control-Allow-Origin'), false)
  }
  assert.equal(calls.length, 0)
})

test('upstream failures, redirects, timeouts and block pages never retry or populate the cache', async t => {
  let time = 0
  const clock = { now: () => time, wait: async ms => { time += ms } }
  const replies = [429, 502, 403, 302, 'timeout', 'html', 200]
  function upstream(url, { signal }) {
    assert.ok(signal instanceof AbortSignal)
    const status = replies.shift()
    if (status === 'timeout') throw new DOMException('timed out', 'TimeoutError')
    if (status === 'html') return new Response('<html>Denied</html>')
    return Response.json([], { status })
  }
  const { get, calls } = fixture(t, { clock, upstream })
  for (const status of [503, 503, 403, 503, 503, 503]) {
    await expectError(await get(search + 'test'), status, 'upstream')
  }
  assert.equal((await get(search + 'test')).status, 200)
  assert.equal(calls.length, 7)
})
