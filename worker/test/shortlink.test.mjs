import assert from 'node:assert/strict'
import test from 'node:test'
import { distanceMeters, fullMapsUrl, parseMapsPlace, parseMapsQuery, shortMapsUrl } from '../../src/places/google-maps.ts'
import { handleRequest } from '../router.mjs'

const origin = 'https://travel-map-ba5ce.web.app'
const short = 'https://maps.app.goo.gl/PublicFixture'
const finalUrl = 'https://www.google.at/maps/place/Stephansdom/@48.2,16.3,15z/data=!3d48.2084!4d16.3731'
const redirect = location => new Response(null, { status: 302, headers: { Location: location } })

function request(input = short, from = origin, method = 'GET') {
  const endpoint = new URL('https://travel-map-shortlink.example.workers.dev/resolve')
  endpoint.searchParams.set('url', input)
  return new Request(endpoint, { method, headers: from ? { Origin: from } : {} })
}

test('decodes place names and prefers the place coordinates', () => {
  assert.deepEqual(parseMapsPlace(
    'https://www.google.de/maps/place/M%C3%BCnchner+Marienplatz/@48.1,11.5,16z?data=%213d48.1374%214d11.5755'
  ), { name: 'Münchner Marienplatz', lat: 48.1374, lng: 11.5755, precision: 'place' })
})

test('labels a fallback map center and rejects untrusted or invalid input', () => {
  assert.deepEqual(parseMapsPlace('https://www.google.com/maps/@47.8,13.04,15z'),
    { name: '', lat: 47.8, lng: 13.04, precision: 'center' })
  assert.equal(parseMapsPlace('https://www.google.com/maps/@91,13,15z'), undefined)
  assert.equal(parseMapsPlace('https://www.google.com/maps/@12,181,15z'), undefined)
  assert.equal(fullMapsUrl('https://www.google.com.example/maps/place/Example'), undefined)
  assert.equal(shortMapsUrl('https://maps.app.goo.gl@elsewhere.example/Fixture'), undefined)
  assert.equal(shortMapsUrl('https://goo.gl/other/Fixture'), undefined)
  assert.ok(shortMapsUrl('https://goo.gl/maps/Fixture'))
})

function publicQuery(value) {
  const url = new URL('https://maps.google.com/')
  url.searchParams.set('q', value)
  url.searchParams.set('ftid', 'public-fixture')
  return url
}

test('accepts coordinates from q and rejects out-of-range Google Maps pins', () => {
  assert.deepEqual(parseMapsQuery(publicQuery('47.7626, 13.0613')),
    { kind: 'coordinates', lat: 47.7626, lng: 13.0613 })
  assert.equal(parseMapsQuery(publicQuery('47.7626, 181')), undefined)
})

test('splits public landmarks from their addresses while preserving the original language', () => {
  for (const [query, name, address] of [
    ['海爾布倫宮 Fürstenweg 37, 5020 Salzburg, 奧地利', '海爾布倫宮', 'Fürstenweg 37, 5020 Salzburg, 奧地利'],
    ['慕尼黑市政廳, Marienplatz 8, 80331 München, 德國', '慕尼黑市政廳', 'Marienplatz 8, 80331 München, 德國'],
    ['Haus der Kunst Prinzregenten Straße 1, 80538 München', 'Haus der Kunst', 'Prinzregenten Straße 1, 80538 München']
  ]) {
    assert.deepEqual(parseMapsQuery(publicQuery(query)), { kind: 'text', query, name, address })
  }
})

test('keeps ambiguous text for the first search and separates the town fallback', () => {
  const query = '米拉貝爾宮, Salzburg, 奧地利'
  assert.deepEqual(parseMapsQuery(publicQuery(query)), { kind: 'text', query, name: '米拉貝爾宮', townQuery: 'Salzburg, 奧地利' })
  assert.equal(parseMapsQuery(new URL('https://maps.google.com/?ftid=public-fixture')), undefined)
})

test('compares public landmark coordinates in meters', () => {
  const palace = { lat: 47.7626, lng: 13.0613 }
  const nearby = { lat: 47.7636, lng: 13.0613 }
  assert.equal(distanceMeters(palace, palace), 0)
  assert.equal(Math.round(distanceMeters(palace, nearby)), 111)
})

test('checks Origin and provides CORS for both Hosting domains and local development', async () => {
  const noUpstream = () => assert.fail('Unexpected upstream call')
  for (const from of [origin, 'https://travel-map-ba5ce.firebaseapp.com', 'http://localhost:5173', 'http://127.0.0.1:5173']) {
    const response = await handleRequest(request(short, from, 'OPTIONS'), noUpstream)
    assert.equal(response.status, 204)
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), from)
  }
  for (const from of ['', 'https://travel-map-ba5ce.web.app.example']) {
    const response = await handleRequest(request(short, from), noUpstream)
    assert.equal(response.status, 403)
    assert.equal(response.headers.has('Access-Control-Allow-Origin'), false)
  }
  assert.equal((await handleRequest(request(finalUrl), noUpstream)).status, 400)
})

test('returns a complete Maps Location after one upstream request', async () => {
  const calls = []
  const response = await handleRequest(request(), async url => {
    calls.push(url)
    assert.equal(url, short)
    return redirect(finalUrl)
  })
  assert.deepEqual(calls, [short])
  assert.equal(response.status, 200)
  assert.equal(await response.text(), finalUrl)
})

test('returns the iPhone q URL without fetching its Google Maps page', async () => {
  const expanded = publicQuery('海爾布倫宮 Fürstenweg 37, 5020 Salzburg, 奧地利').href
  const calls = []
  const response = await handleRequest(request(), async url => {
    calls.push(url)
    return redirect(expanded)
  })
  assert.deepEqual(calls, [short])
  assert.equal(response.status, 200)
  assert.equal(await response.text(), expanded)
})

test('follows an absolute or relative redirect, then unwraps Google consent', async () => {
  const calls = []
  const consent = new URL('https://consent.google.com/m')
  consent.searchParams.set('continue', finalUrl)
  const response = await handleRequest(request(), async (url, init) => {
    calls.push(url)
    assert.equal(init.redirect, 'manual')
    assert.equal(init.headers, undefined)
    if (url === short) return redirect('/NextFixture')
    if (url.endsWith('/NextFixture')) return redirect(consent.href)
    assert.fail('Should not fetch consent or the complete Maps URL')
  })
  assert.deepEqual(calls, [short, 'https://maps.app.goo.gl/NextFixture'])
  assert.equal(response.status, 200)
  assert.equal(await response.text(), finalUrl)
})

test('stops before requesting a non-Google target or consent continuation', async () => {
  for (const target of ['https://www.google.de.example/maps', 'http://www.google.de/maps',
    'https://consent.google.com/m?continue=https%3A%2F%2Foutside.example']) {
    let calls = 0
    const response = await handleRequest(request(), async () => {
      calls++
      return redirect(target)
    })
    assert.equal(response.status, 502)
    assert.equal(calls, 1)
  }
})

test('rejects a Google sorry Location without requesting the blocking page', async () => {
  const calls = []
  const response = await handleRequest(request(), async url => {
    calls.push(url)
    assert.equal(url, short)
    return redirect('https://www.google.com/sorry/index')
  })
  assert.deepEqual(calls, [short])
  assert.equal(response.status, 502)
})

test('permits five redirects with a final URL and rejects excess redirects and loops', async () => {
  let calls = 0
  const allowed = await handleRequest(request(), async () => {
    calls++
    if (calls < 5) return redirect('/Hop' + calls)
    assert.equal(calls, 5)
    return redirect(finalUrl)
  })
  assert.equal(allowed.status, 200)
  assert.equal(await allowed.text(), finalUrl)
  assert.equal(calls, 5)
  calls = 0
  const excess = await handleRequest(request(), async () => redirect('/Hop' + ++calls))
  assert.equal(excess.status, 502)
  assert.equal(calls, 6)
  calls = 0
  const loop = await handleRequest(request(), async () => {
    calls++
    return redirect(short)
  })
  assert.equal(loop.status, 502)
  assert.equal(calls, 1)
})
