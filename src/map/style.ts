import type { ExpressionSpecification, FilterSpecification, LayerSpecification, StyleSpecification, VectorSourceSpecification } from 'maplibre-gl'
import positron from './positron.json' with { type: 'json' }
import { layerTuning, poiMaxRank } from './style-config.ts'

const sourceId = 'openmaptiles'
const baseLayers = positron.layers as unknown as LayerSpecification[]
const districtClasses = ['borough', 'suburb', 'quarter', 'neighbourhood']

export const onlineSource: VectorSourceSpecification = {
  type: 'vector',
  url: 'https://tiles.openfreemap.org/planet',
  // The map control supplies the three attribution links with the required wording.
  attribution: '',
}

function localName(separator: string): ExpressionSpecification {
  return [
    'case', ['all', ['has', 'name:latin'], ['has', 'name:nonlatin']],
    ['concat', ['get', 'name:latin'], separator, ['get', 'name:nonlatin']],
    ['coalesce', ['get', 'name:latin'], ['get', 'name'], ['get', 'name_en'], ''],
  ]
}

const named = ['!=', localName(' '), ''] satisfies ExpressionSpecification
const classIs = (value: string): ExpressionSpecification => ['==', ['get', 'class'], value]
const subclassIs = (value: string): ExpressionSpecification => ['==', ['get', 'subclass'], value]
const rankAtMost = (rank: number): ExpressionSpecification => ['<=', ['number', ['get', 'rank'], rank + 1], rank]
const mainStation: ExpressionSpecification = ['all', classIs('railway'), subclassIs('station'), rankAtMost(poiMaxRank.mainStation)]
const lowercaseName: ExpressionSpecification = ['downcase', ['concat', localName(' '), ' ']]

// The schema usually exposes a cathedral as a Christian place of worship.
const cathedral: ExpressionSpecification = ['all', rankAtMost(poiMaxRank.cathedral), ['any',
  classIs('cathedral'), subclassIs('cathedral'),
  ['all', classIs('place_of_worship'), subclassIs('christian'), ['any',
    ...['dom ', 'kathedrale', 'cathedral', 'cathédrale', 'duomo', 'catedral', 'münster'].map(
      (term): ExpressionSpecification => ['in', term, lowercaseName],
    ),
  ]],
]]

const landmarkFilter: FilterSpecification = ['all', named, ['any',
  cathedral,
  ['all', ['match', ['get', 'class'], ['castle', 'palace'], true, false], rankAtMost(poiMaxRank.castle)],
  ['all', classIs('museum'), rankAtMost(poiMaxRank.museum)],
  ['all', classIs('square'), rankAtMost(poiMaxRank.square)],
  mainStation,
]]

const districtFilter: ExpressionSpecification = ['match', ['get', 'class'], districtClasses, true, false]

const additionalLayers: Record<string, LayerSpecification[]> = {
  landcover_wood: [{
    id: 'green-landcover',
    type: 'fill',
    source: sourceId,
    'source-layer': 'landcover',
    filter: classIs('grass'),
  }],
  waterway_line_label: [{
    id: 'landmark-name',
    type: 'symbol',
    source: sourceId,
    'source-layer': 'poi',
    filter: landmarkFilter,
    layout: {
      'text-field': localName('\n'),
      'text-font': ['Noto Sans Regular'],
      'text-variable-anchor': ['center', 'top', 'bottom'],
      'text-radial-offset': 0.45,
      'text-max-width': 10,
    },
  }, {
    id: 'station-name',
    type: 'symbol',
    source: sourceId,
    'source-layer': 'poi',
    filter: ['all', named, classIs('railway'), ['!', mainStation], ['any',
      ['all', subclassIs('station'), rankAtMost(poiMaxRank.station)],
      ['all', subclassIs('halt'), rankAtMost(poiMaxRank.halt)],
      ['all', subclassIs('subway'), rankAtMost(poiMaxRank.subway)],
    ]],
    layout: {
      'text-field': localName('\n'),
      'text-font': ['Noto Sans Regular'],
      'text-max-width': 10,
    },
  }, {
    id: 'park-name',
    type: 'symbol',
    source: sourceId,
    'source-layer': 'poi',
    filter: ['all', named, classIs('park'), subclassIs('park'), rankAtMost(poiMaxRank.park)],
    layout: {
      'text-field': localName('\n'),
      'text-font': ['Noto Sans Italic'],
    },
  }, {
    id: 'hill-name',
    type: 'symbol',
    source: sourceId,
    'source-layer': 'mountain_peak',
    filter: ['all', named, ['match', ['get', 'class'], ['peak', 'hill'], true, false]],
    layout: {
      'text-field': localName('\n'),
      'text-font': ['Noto Sans Italic'],
    },
  }],
  label_other: [{
    id: 'district-name',
    type: 'symbol',
    source: sourceId,
    'source-layer': 'place',
    filter: ['all', named, districtFilter],
    layout: {
      'text-field': localName('\n'),
      'text-font': ['Noto Sans Bold'],
      'text-transform': 'uppercase',
      'text-max-width': 12,
      'text-padding': 4,
    },
  }],
}

function tuneLayer(layer: LayerSpecification): LayerSpecification {
  const tuning = layerTuning[layer.id]
  if (!tuning) throw new Error(`Missing style settings for ${layer.id}`)
  const { paint, layout, ...zoom } = tuning
  const result = { ...layer, ...zoom } as LayerSpecification
  if (paint) result.paint = { ...layer.paint, ...paint }
  if (layout) result.layout = { ...layer.layout, ...layout }
  if (result.id === 'park' && result.type === 'fill') {
    result.filter = ['all', result.filter as ExpressionSpecification,
      ['match', ['get', 'class'], ['park', 'nature_reserve', 'national_park', 'conservation'], true, false]]
  }
  if (result.type === 'symbol') {
    if (Array.isArray(result.layout?.['text-field']) && result.layout['text-field'][0] === 'case') {
      result.layout['text-field'] = localName(result.layout['symbol-placement'] === 'line' ? ' ' : '\n')
    }
    // The Positron filters extended below all use expression syntax.
    const baseFilter = result.filter as ExpressionSpecification
    switch (result.id) {
      case 'label_other':
        result.filter = ['all', baseFilter, ['!', districtFilter]]
        break
      case 'waterway_line_label':
        result.filter = ['all', baseFilter, ['match', ['get', 'class'], ['river', 'canal'], true, false],
          ['!=', ['get', 'brunnel'], 'tunnel']]
        break
      case 'highway-name-minor':
        result.filter = ['any', baseFilter, ['all', classIs('path'), subclassIs('pedestrian')]]
        break
      case 'highway-name-path':
        result.filter = ['all', baseFilter, ['!', subclassIs('pedestrian')]]
        break
    }
  }
  return result
}

export function buildStyle(source: VectorSourceSpecification = onlineSource): StyleSpecification {
  // MapLibre requires an absolute sprite URL when the style is supplied as an object.
  const origin = globalThis.location?.origin ?? ''
  return {
    version: 8,
    sources: { [sourceId]: source },
    glyphs: origin + '/basemap/fonts/{fontstack}/{range}.pbf',
    sprite: origin + '/basemap/sprites/ofm',
    layers: baseLayers.flatMap(layer => [...(additionalLayers[layer.id] ?? []), layer]).map(tuneLayer),
  }
}
