import assert from 'node:assert/strict'
import test from 'node:test'
import { parseMapsPlace, parseMapsQuery, withoutCountry } from '../src/places/google-maps.ts'
import { coordinates, distinctResults, locateGoogle, rankPhoton, searchMessage } from '../src/places/search.ts'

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
  assert.deepEqual(distinctResults([hit, { ...hit, name: 'near', lat: hit.lat + 0.0001 },
    { ...hit, name: 'way', osm: 'W10', lat: hit.lat + 0.001 }, { ...hit, osm: 'W10', lat: hit.lat + 1 }])
    .map(place => place.name), ['Fixture', 'way'])
  const items = ['boundary', 'railway', 'historic', 'highway', 'other', 'tourism', 'place'].map(osm_key => ({
    properties: { osm_key }, geometry: { coordinates: [13, 47] },
  }))
  assert.deepEqual(rankPhoton(items).map(item => item.properties.osm_key),
    ['historic', 'tourism', 'railway', 'other', 'boundary', 'place'])
  for (const code of ['busy', 'daily_limit', 'upstream', 'disabled']) assert.match(searchMessage(new Error(code)), /座標/)
})
