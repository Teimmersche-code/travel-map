import assert from 'node:assert/strict'
import test from 'node:test'
import { parseMapsPlace, parseMapsQuery, withoutCountry } from '../src/places/google-maps.ts'
import { coordinates, distinctResults, locateGoogle, rankPhoton, searchMessage } from '../src/places/search.ts'
import { typeName } from '../src/places/place-types.ts'
import { confirmName } from '../src/places/confirm-name.ts'

const signal = new AbortController().signal
const queryUrl = text => 'https://maps.google.com/?' + new URLSearchParams({ q: text, ftid: 'public-fixture' })
const hit = { name: 'Fixture', chinese: '示例', lat: 47.7, lng: 13.1, address: 'Fixture 1', source: '名稱搜尋' }

test('complete maps URLs use pin coordinates and separate name and address', () => {
  const route = name => 'https://www.google.com/maps/place/' + encodeURIComponent(name)
  assert.deepEqual(parseMapsPlace(route('美泉宮, Schönbrunner Schloßstraße 47, Wien') + '/@48,16,15z/data=!3d48.18!4d16.31'),
    { name: '美泉宮', address: 'Schönbrunner Schloßstraße 47, Wien', lat: 48.18, lng: 16.31, precision: 'place' })
  assert.deepEqual(parseMapsPlace(route('海爾布倫宮 Fürstenweg 37, Salzburg') + '/@48,16,15z'),
    { name: '海爾布倫宮', address: 'Fürstenweg 37, Salzburg', lat: 48, lng: 16, precision: 'center' })
})

test('expanded q URLs cover public landmarks, German suffix and bounds', () => {
  for (const [text, name, address] of [
    ['海爾布倫宮 Fürstenweg 37, 5020 Salzburg, 奧地利', '海爾布倫宮', 'Fürstenweg 37, 5020 Salzburg, 奧地利'],
    ['美泉宮 Schönbrunner Schloßstraße 47', '美泉宮', 'Schönbrunner Schloßstraße 47'],
    ['Schloss Schönbrunn Schönbrunner Schloßstraße 47, Wien', 'Schloss Schönbrunn', 'Schönbrunner Schloßstraße 47, Wien'],
  ]) assert.deepEqual(parseMapsQuery(new URL(queryUrl(text))), { kind: 'text', query: text, name, address })
  assert.equal(withoutCountry('奧地利哈爾施塔特'), '哈爾施塔特')
  assert.equal(withoutCountry('哈爾施塔特，奧地利'), '哈爾施塔特')
  assert.equal(coordinates(91, 20), undefined)
})

test('expanded coordinates avoid lookup, address failure falls back once, names retry in Simplified Chinese', async () => {
  const calls = []
  const find = async (text, _, __, source) => {
    calls.push([text, source])
    return calls.length === 2 ? [hit] : []
  }
  const [lat, lng] = [47.7, 13.1]
  assert.deepEqual(await locateGoogle(queryUrl(lat + ', ' + lng), undefined, signal, find),
    { lat, lng, name: '', address: '', source: 'Google Maps 網址' })
  const text = '美泉宮 Schönbrunner Schloßstraße 47'
  const address = await locateGoogle(queryUrl(text), undefined, signal, find)
  assert.equal(address.name, '美泉宮')
  assert.equal(address.chinese, undefined)
  assert.deepEqual(calls.map(([query]) => query), ['Schönbrunner Schloßstraße 47', text])
  calls.length = 0
  assert.equal((await locateGoogle(queryUrl('奧地利哈爾施塔特'), undefined, signal, find)).name, '哈爾施塔特')
  assert.deepEqual(calls.map(([query]) => query), ['哈爾施塔特', '哈尔施塔特'])
  assert.equal(await locateGoogle(queryUrl('奧地利哈爾施塔特'), undefined, signal, async () => []), undefined)
})

test('results dedupe by OSM id or distance, and Photon ranking keeps order inside groups', () => {
  assert.deepEqual(distinctResults([hit, { ...hit, name: 'near', lat: hit.lat + 10 / 111195 },
    { ...hit, name: 'way', osm: 'W10', lat: hit.lat + 0.001 }, { ...hit, osm: 'W10', lat: hit.lat + 1 }])
    .map(place => place.name), ['Fixture', 'near', 'way'])
  const items = ['boundary', 'railway', 'historic', 'highway', 'other', 'tourism', 'place'].map(osm_key => ({
    properties: { osm_key }, geometry: { coordinates: [13, 47] },
  }))
  assert.deepEqual(rankPhoton(items).map(item => item.properties.osm_key),
    ['historic', 'tourism', 'railway', 'other', 'boundary', 'place'])
  for (const code of ['busy', 'daily_limit', 'upstream', 'disabled']) assert.match(searchMessage(new Error(code)), /座標/)
})

test('uses the four type lookup levels and compares both names, type and city within 300 meters', () => {
  assert.deepEqual([typeName('aerialway', 'station'), typeName('railway', 'station'),
    typeName('historic', 'fixture'), typeName('fixture', 'fixture')], ['纜車站', '車站', '古蹟', '地點'])
  const row = { ...hit, city: 'Port', type: '車站' }
  for (const delta of [{ name: 'Other' }, { chinese: '另一站' }, { type: '建築' }, { city: 'Harbour' }, { lat: row.lat + .003 }]) {
    assert.equal(distinctResults([row, { ...row, ...delta }]).length, 2)
  }
  assert.deepEqual(distinctResults([row, { ...row, lat: row.lat + .002 }]), [row])
})

test('ambiguous non-German address tries full text then town and protects short proper names', async () => {
  const query = 'Palais Exemple Rue Lune 12, 01000 Port Fictif, France'
  const calls = []
  const result = await locateGoogle(queryUrl(query), undefined, signal, async (q, _, __, source) => {
    calls.push(q)
    return calls.length === 2 ? [{ ...hit, name: 'Port Fictif', source }] : []
  })
  assert.deepEqual(calls, [query, '01000 Port Fictif, France'])
  assert.deepEqual([result.source, result.precision, result.city], ['Google Maps 網址（城鎮定位）', '區域', 'Port Fictif'])
  for (const name of ['西班牙廣場', '英國花園']) assert.equal(withoutCountry(name), name)
  assert.equal(withoutCountry('南韓紙帆車站'), '紙帆車站')
  assert.equal(withoutCountry('紙帆車站，日本'), '紙帆車站')
})

test('keeps readable place information when a full URL lacks coordinates', async () => {
  let details
  const result = await locateGoogle('https://www.google.com/maps/place/Paper+Hall,+Fixture+Lane', undefined, signal,
    () => assert.fail('Unexpected geocoder request'), undefined, value => { details = value })
  assert.equal(result, undefined)
  assert.deepEqual(details, { name: 'Paper Hall', address: 'Fixture Lane' })
})

test('OSM names skip both services and a Wikidata label skips translation', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(url)
    assert.match(init.headers['Api-User-Agent'], /GuideMap/)
    return Response.json({ entities: { Q123: { labels: { zh: { value: '纸帆' }, 'zh-tw': { value: '紙帆站' } } } } })
  })
  assert.equal(await confirmName(hit, signal), hit)
  assert.equal(calls.length, 0)
  const result = await confirmName({ ...hit, chinese: undefined, wikidata: 'Q123' }, signal)
  assert.equal(result.chinese, '紙帆站')
  assert.equal(calls.length, 1)
})

test('each service has its own deadline and translation sends only the name and language pair', async t => {
  const place = { ...hit, chinese: undefined, wikidata: 'Q456', translationName: 'Maison Fictive', country: 'FR' }
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(new URL(url))
    if (calls.length === 1) return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason)))
    assert.deepEqual(Object.fromEntries(calls.at(-1).searchParams), { q: 'Maison Fictive', langpair: 'fr|zh-TW' })
    return Response.json({ responseStatus: 200, responseData: { translatedText: '紙帆屋' } })
  })
  assert.equal((await confirmName(place, signal)).machineTranslated, true)
  assert.equal(calls.length, 2)
  globalThis.fetch.mock.mockImplementation(async () => { throw new Error('offline') })
  assert.equal(await confirmName(place, signal), place)
})
