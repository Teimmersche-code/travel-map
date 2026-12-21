import assert from 'node:assert/strict'
import test from 'node:test'
import { locateGoogle, photonPlaces, searchPlaces, searchViewbox } from '../src/places/search.ts'

const signal = new AbortController().signal
const view = { lat: 48, lng: 13, zoom: 12, bounds: [12, 47, 14, 49] }
const query = '星港展廳, Papierweg 12'
const link = 'https://maps.google.com/?' + new URLSearchParams({ q: query })
const point = { lat: '48', lon: '13', name: '測試地址', address: { road: 'Papierweg' } }

function mockSearch(t, handle) {
  const cache = new Map()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => cache.get(key), setItem: (key, value) => cache.set(key, value),
  } })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
    const params = new URL(url).searchParams
    calls.push(params)
    return handle(params, signal)
  })
  return { cache, calls }
}

test('Photon retries network, HTTP, JSON and invalid feature failures without caching them', async t => {
  const failures = [() => { throw Error('network') }, () => new Response(null, { status: 503 }),
    () => new Response('{'), () => Response.json({}), () => Response.json({ features: [{}] }),
    () => Response.json({ features: [{ geometry: { coordinates: [13, 48] }, properties: { name: 3 } }] })]
  const { cache } = mockSearch(t, () => failures.shift()())
  while (failures.length) {
    await assert.rejects(photonPlaces('星港展廳', view, signal))
    assert.equal(cache.size, 0)
  }
})

test('Photon accepts and caches zero matches', async t => {
  const { calls } = mockSearch(t, () => Response.json({ features: [] }))
  for (let i = 0; i < 2; i++) assert.deepEqual(await photonPlaces('星港展廳', view, signal), [])
  assert.equal(calls.length, 1)
})

for (const user of [false, true]) test('Photon aborts on ' + (user ? 'user cancellation' : 'three-second timeout'), async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const controller = new AbortController()
  let request
  const { cache } = mockSearch(t, (_, signal) => new Promise((_, reject) => {
    request = signal
    signal.addEventListener('abort', () => reject(signal.reason))
  }))
  const result = assert.rejects(photonPlaces('星港展廳', view, controller.signal), { name: 'AbortError' })
  t.mock.timers.tick(2999)
  assert.equal(request.aborted, false)
  if (user) controller.abort()
  else t.mock.timers.tick(1)
  assert.equal(request.aborted, true)
  assert.equal(controller.signal.aborted, user)
  await result
  assert.equal(cache.size, 0)
})

test('formal search cache separates map bias and country scope', async t => {
  const { calls } = mockSearch(t, () => Response.json([point]))
  for (const scope of [view, undefined, view, undefined]) await searchPlaces('星港', scope, signal, '名稱搜尋', ['AT'])
  await searchPlaces('星港', undefined, signal)
  assert.equal(calls.length, 3)
  assert.equal(calls[0].get('viewbox'), searchViewbox(view))
  assert.equal(calls[0].get('bounded'), '0')
  assert.equal(searchViewbox({ ...view, zoom: 1 }), undefined)
  for (const params of calls.slice(1)) assert.ok(!params.has('viewbox') && !params.has('bounded'))
  assert.equal(calls[1].get('countrycodes'), 'at')
  assert.equal(calls[2].has('countrycodes'), false)
})

test('Maps uses the nearest of ten name hits within 5 km and retains the pasted name', async t => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ ...point, lat: String(48.04 - i * .004),
    name: '測試館', category: 'tourism', type: 'museum' }))
  const { calls } = mockSearch(t, params => Response.json(params.has('countrycodes') ? [] :
    params.get('bounded') === '1' ? rows : [point]))
  const result = await locateGoogle(link, view, signal)
  assert.deepEqual(calls.map(q => q.get('q')), ['Papierweg 12', '星港展廳'])
  assert.equal(calls[1].get('limit'), '10')
  assert.equal(calls[1].get('bounded'), '1')
  const [west, north, east, south] = calls[1].get('viewbox').split(',').map(Number)
  assert.ok(Math.abs(east - west - .1344) < .001 && Math.abs(north - south - .09) < .001)
  assert.equal(result.name, '星港展廳')
  assert.equal(result.lat, Number(rows[9].lat))
  assert.equal(result.source, 'Google Maps 網址（名稱定位）')
  assert.equal(result.precision, undefined)
  assert.ok(result.type)
})

for (const reason of ['far', 'empty', 'failure']) test('Maps keeps the address when the name lookup is ' + reason, async t => {
  const { calls } = mockSearch(t, params => {
    if (params.get('bounded') !== '1') return Response.json([point])
    if (reason === 'failure') throw Error('network')
    return Response.json(reason === 'far' ? [{ ...point, lat: '48.04', lon: '13.06' }] : [])
  })
  const result = await locateGoogle(link, view, signal)
  assert.equal(calls.length, 2)
  assert.equal(result.source, 'Google Maps 網址（地址定位）')
  assert.equal(result.precision, '街道')
  assert.equal(result.lat, 48)
})

test('Maps retries only the full query if address lookup fails', async t => {
  const { calls } = mockSearch(t, params => {
    if (params.get('q') !== query) throw Error('network')
    return Response.json([point])
  })
  assert.equal((await locateGoogle(link, view, signal)).name, '星港展廳')
  assert.deepEqual(calls.map(q => q.get('q')), ['Papierweg 12', query])
})
