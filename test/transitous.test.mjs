import assert from 'node:assert/strict'
import test from 'node:test'
import { queryWindow } from '../src/legs/journeys.ts'
import { routeQueryBusy, runRouteQuery, subscribeRouteQuery } from '../src/legs/transitous.ts'

test('leaving the trip cancels walking without returning a draft and releases the lock', async t => {
  const controller = new AbortController()
  const started = Promise.withResolvers()
  mockBrowser(t, true, async (_, { signal }) => {
    started.resolve()
    await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
  })
  const operation = runRouteQuery(({ walking }) => walking(from, to), controller.signal)
  await started.promise
  controller.abort()
  await assert.rejects(operation, { name: 'AbortError' })
  assert.equal(routeQueryBusy(), false)
})

const from = { lat: 12, lng: 34 }
const to = { lat: 12.01, lng: 34 }
const window = queryWindow('now', 'UTC', new Date('2027-04-05T10:00:00Z'))
const empty = { direct: [], itineraries: [] }

function mockBrowser(t, online, fetch) {
  const original = Object.getOwnPropertyDescriptor(navigator, 'onLine')
  Object.defineProperty(navigator, 'onLine', { value: online, configurable: true })
  t.after(() => {
    if (original) Object.defineProperty(navigator, 'onLine', original)
    else Reflect.deleteProperty(navigator, 'onLine')
  })
  return t.mock.method(globalThis, 'fetch', fetch)
}

test('holds one lock across walk and up to two transit requests', async t => {
  const urls = []
  let active = 0
  let release
  const gate = new Promise(resolve => { release = resolve })
  mockBrowser(t, true, async (input, init) => {
    const url = new URL(input)
    urls.push(url)
    assert.equal(url.origin + url.pathname, 'https://api.transitous.org/api/v6/plan')
    assert.equal(init.referrerPolicy, undefined)
    assert.ok(init.signal instanceof AbortSignal)
    assert.equal(++active, 1)
    await gate
    --active
    return Response.json({ ...empty, nextPageCursor: 'LATER|1806920100' })
  })
  const states = []
  const unsubscribe = subscribeRouteQuery(() => states.push(routeQueryBusy()))
  t.after(unsubscribe)
  const operation = runRouteQuery(async ({ walking, transit }) => Promise.all([walking(from, to), transit(from, to, window)]))
  await assert.rejects(runRouteQuery(async () => {}), /查詢中/)
  release()
  const [draft, options] = await operation
  assert.equal(draft.draftKind, 'straight')
  assert.deepEqual(options, [])
  assert.deepEqual(states, [true, false])
  assert.equal(urls.length, 3)
  assert.equal(urls[0].searchParams.get('maxDirectTime'), '7200')
  assert.equal(urls[0].searchParams.get('transitModes'), '')
  assert.equal(urls[1].searchParams.get('directModes'), '')
  assert.equal(urls[1].searchParams.get('searchWindow'), '7200')
  assert.equal(urls[1].searchParams.has('pageCursor'), false)
  assert.equal(urls[2].searchParams.get('pageCursor'), 'LATER|1806920100')
})

test('offline actions never fetch and a distant online destination needs no walk request', async t => {
  const fetch = mockBrowser(t, false, async () => Response.json(empty))
  assert.equal((await runRouteQuery(({ walking }) => walking(from, to))).draftKind, 'pending')
  await assert.rejects(runRouteQuery(({ transit }) => transit(from, to, window)), /需要網路/)
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
  assert.equal((await runRouteQuery(({ walking }) => walking(from, { lat: 12.1, lng: 34 }))).draftKind, 'straight')
  assert.equal(fetch.mock.callCount(), 0)
})

test('a page covering the window needs no further call and a failed walk remains pending', async t => {
  const fetch = mockBrowser(t, true, async input => new URL(input).searchParams.get('directModes') === 'WALK'
    ? new Response(null, { status: 503 })
    : Response.json({ ...empty, nextPageCursor: 'LATER|' + (+window.end / 1000) }))
  assert.deepEqual(await runRouteQuery(({ transit }) => transit(from, to, window)), [])
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal((await runRouteQuery(({ walking }) => walking(from, to))).draftKind, 'pending')
})
