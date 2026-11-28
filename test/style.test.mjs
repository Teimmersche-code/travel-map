import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { buildStyle, onlineSource } from '../src/map/style.ts'
import { layerTuning, poiMaxRank } from '../src/map/style-config.ts'

const require = createRequire(import.meta.url)
const requireFromMapLibre = createRequire(require.resolve('maplibre-gl'))
const { featureFilter, validateStyleMin } = requireFromMapLibre('@maplibre/maplibre-gl-style-spec')
const style = buildStyle()
const byId = Object.fromEntries(style.layers.map(layer => [layer.id, layer]))

test('the valid style has one replaceable vector source', () => {
  assert.deepEqual(validateStyleMin(style).map(error => error.message), [])
  assert.deepEqual(style.sources, { openmaptiles: onlineSource })
  for (const layer of style.layers) {
    assert.equal(layer.source, layer.type === 'background' ? undefined : 'openmaptiles', layer.id)
  }
  const replacement = { type: 'vector', url: 'pmtiles://example.pmtiles' }
  const withReplacement = buildStyle(replacement)
  assert.deepEqual(withReplacement.sources, { openmaptiles: replacement })
  assert.deepEqual(withReplacement.layers, style.layers)
})

test('only the vector source has a remote URL', () => {
  const urls = JSON.stringify(style).match(/https?:\/\/[^"\s]+/g)
  assert.deepEqual(urls, ['https://tiles.openfreemap.org/planet'])
  assert.equal(style.glyphs, '/basemap/fonts/{fontstack}/{range}.pbf')
  assert.equal(style.sprite, '/basemap/sprites/ofm')
})

test('POI layers are rank-limited name labels and exclude business categories', () => {
  const poiLayers = style.layers.filter(layer => layer['source-layer'] === 'poi')
  assert.deepEqual(poiLayers.map(layer => layer.id).sort(), ['landmark-name', 'park-name', 'station-name'])
  const mockPoint = (category, subclass, rank, name = 'Example') => ({
    type: 1,
    properties: { class: category, subclass, name, rank },
  })
  for (const layer of poiLayers) {
    assert.equal(layer.type, 'symbol')
    assert.equal(layer.layout['icon-image'], undefined)
    assert.match(JSON.stringify(layer.filter), /"rank"/)
    const matches = featureFilter(layer.filter).filter
    for (const category of ['shop', 'restaurant', 'cafe', 'fast_food', 'hotel', 'lodging', 'attraction']) {
      assert.equal(matches({ zoom: 17 }, mockPoint(category, category, 1)), false, `${layer.id}: ${category}`)
    }
  }
  const matchesLandmark = featureFilter(byId['landmark-name'].filter).filter
  const examples = [
    ['place_of_worship', 'christian', 'Example Cathedral', poiMaxRank.cathedral],
    ['castle', 'castle', 'Example Castle', poiMaxRank.castle],
    ['palace', 'palace', 'Example Palace', poiMaxRank.castle],
    ['museum', 'museum', 'Example Museum', poiMaxRank.museum],
    ['square', 'square', 'Example Square', poiMaxRank.square],
    ['railway', 'station', 'Example Central Station', poiMaxRank.mainStation],
  ]
  for (const [category, subclass, name, limit] of examples) {
    assert.equal(matchesLandmark({ zoom: 17 }, mockPoint(category, subclass, limit, name)), true, name)
    assert.equal(matchesLandmark({ zoom: 17 }, mockPoint(category, subclass, limit + 1, name)), false, name)
  }
  assert.equal(matchesLandmark({ zoom: 17 }, mockPoint('place_of_worship', 'christian', 1, 'Example Chapel')), false)
  const noRank = mockPoint('museum', 'museum', undefined)
  delete noRank.properties.rank
  assert.equal(matchesLandmark({ zoom: 17 }, noRank), false)
})

test('all layer colors, label spacing and sizes, and visibility zooms come from the style settings', () => {
  for (const layer of style.layers) {
    const settings = layerTuning[layer.id]
    assert.ok(settings, layer.id)
    for (const [key, value] of Object.entries(layer.paint ?? {})) {
      if (key.endsWith('-color')) assert.deepEqual(value, settings.paint?.[key], `${layer.id} ${key}`)
    }
    if (layer.layout?.['text-field']) {
      for (const key of ['text-size', 'text-letter-spacing']) {
        assert.notEqual(settings.layout?.[key], undefined, `${layer.id} ${key}`)
        assert.deepEqual(layer.layout[key], settings.layout[key], `${layer.id} ${key}`)
      }
    }
    for (const key of ['minzoom', 'maxzoom']) {
      assert.equal(layer[key], settings[key], `${layer.id} ${key}`)
    }
  }
  assert.equal(byId['highway-name-major'].minzoom, 13)
  assert.equal(byId['highway-name-minor'].minzoom, 15)
  assert.equal(byId['district-name'].layout['text-transform'], 'uppercase')
  assert.equal(byId.waterway_line_label.layout['symbol-placement'], 'line')
  assert.ok(byId.building.minzoom >= 15)
})
