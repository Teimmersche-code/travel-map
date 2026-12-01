import type { ExpressionSpecification } from 'maplibre-gl'
import type { Segment } from '../model'

export const routeColors: Record<Segment['mode'] | 'manual', string> = {
  train: '#172750', metro: '#7131c7', tram: '#008433', bus: '#cc2408',
  other: '#00839b', walk: '#666b72', manual: '#302925',
}
export const ROUTE_NAME_MIN_ZOOM = 14

type StyleValue = string | number | boolean | string[] | ExpressionSpecification

interface LayerTuning {
  minzoom?: number
  maxzoom?: number
  paint?: Record<string, StyleValue>
  layout?: Record<string, StyleValue>
}

const land = '#f4f3ef'
const water = '#d1e2e7'
const waterText = '#426677'
const roadText = '#414a48'
const roadCasing = '#d4d4ce'
const rail = '#a5afb1'
const boundary = '#b2b0a9'
const white = '#fff'

function label(minzoom: number, size: number | ExpressionSpecification, color: string, spacing = 0): LayerTuning {
  return {
    minzoom,
    layout: { 'text-size': size, 'text-letter-spacing': spacing },
    paint: { 'text-color': color, 'text-halo-color': white, 'text-halo-width': 1 },
  }
}

const waterPointName: ExpressionSpecification = ['case', ['all', ['has', 'name:latin'], ['has', 'name:nonlatin']],
  ['concat', ['get', 'name:latin'], '\n', ['get', 'name:nonlatin']],
  ['coalesce', ['get', 'name:latin'], ['get', 'name'], ['get', 'name_en'], '']]
const lowerWaterName: ExpressionSpecification = ['downcase', waterPointName]
// The water_name points use class=lake for everything from fountains to lakes, with no area attribute.
const smallWater: ExpressionSpecification = ['any', ['match', ['get', 'class'], ['pond', 'fountain'], true, false],
  ...['brunnen', 'teich', 'tümpel', 'fountain', 'pond', 'fontaine'].map(
    (word): ExpressionSpecification => ['in', word, lowerWaterName],
  )]
const waterPointLabel = label(0, ['interpolate', ['linear'], ['zoom'], 0, 10, 13, 12], waterText, 0.06)

// OpenMapTiles ranks are local to a grid cell and differ greatly by category.
export const poiMaxRank = {
  cathedral: 360,
  castle: 100,
  museum: 55,
  square: 35,
  mainStation: 2,
  station: 20,
  halt: 8,
  subway: 8,
  park: 20,
}

export const layerTuning: Record<string, LayerTuning> = {
  // Land, water, and vegetation
  background: { paint: { 'background-color': land } },
  park: { paint: { 'fill-color': '#dfe9dd' } },
  water: { paint: { 'fill-color': water } },
  landcover_ice_shelf: { maxzoom: 8, paint: { 'fill-color': '#fafafa' } },
  landcover_glacier: { maxzoom: 8, paint: { 'fill-color': '#fafafa' } },
  landuse_residential: { maxzoom: 16, paint: { 'fill-color': '#eeede8' } },
  'green-landcover': { minzoom: 11, paint: { 'fill-color': '#e4ede0' } },
  landcover_wood: { minzoom: 10, paint: { 'fill-color': '#dce8dc' } },
  waterway: { paint: { 'line-color': water } },
  waterway_line_label: label(10, 12, waterText, 0.07),
  water_name_point_label: {
    ...waterPointLabel,
    layout: {
      ...waterPointLabel.layout,
      'text-field': ['step', ['zoom'], ['case', smallWater, '', waterPointName], 17, waterPointName],
    },
  },
  water_name_line_label: label(7, 12, waterText, 0.07),
  'hill-name': label(12, 11, '#506851', 0.04),
  'park-name': label(14, 11, '#506851', 0.04),

  // Buildings, roads, and aeroways
  building: { minzoom: 15.5, paint: { 'fill-color': '#f0efeb', 'fill-outline-color': '#dfded8' } },
  tunnel_motorway_casing: { minzoom: 6, paint: { 'line-color': roadCasing } },
  tunnel_motorway_inner: { minzoom: 6, paint: { 'line-color': '#eaeae8' } },
  'aeroway-taxiway': { minzoom: 12, paint: { 'line-color': '#e0e0dc' } },
  'aeroway-runway-casing': { minzoom: 11, paint: { 'line-color': '#e0e0dc' } },
  'aeroway-area': { minzoom: 4, paint: { 'fill-color': white } },
  'aeroway-runway': { minzoom: 11, paint: { 'line-color': white } },
  road_area_pier: { paint: { 'fill-color': land } },
  road_pier: { paint: { 'line-color': land } },
  highway_path: { paint: { 'line-color': '#e4e2db' } },
  highway_minor: { minzoom: 8, paint: { 'line-color': '#deddd6' } },
  highway_major_casing: { minzoom: 11, paint: { 'line-color': roadCasing } },
  highway_major_inner: { minzoom: 11, paint: { 'line-color': white } },
  highway_major_subtle: { maxzoom: 11, paint: { 'line-color': '#d6d6d1' } },
  highway_motorway_casing: { minzoom: 6, paint: { 'line-color': roadCasing } },
  highway_motorway_inner: { minzoom: 6, paint: { 'line-color': white } },
  highway_motorway_subtle: { maxzoom: 6, paint: { 'line-color': '#dcdcd7' } },
  highway_motorway_bridge_casing: { minzoom: 6, paint: { 'line-color': roadCasing } },
  highway_motorway_bridge_inner: { minzoom: 6, paint: { 'line-color': white } },
  'highway-name-path': label(16, 11, '#56615e'),
  'highway-name-minor': label(15, ['interpolate', ['linear'], ['zoom'], 15, 11.5, 17, 12.5], roadText),
  'highway-name-major': label(13, ['interpolate', ['linear'], ['zoom'], 13, 12, 17, 13], roadText),
  'highway-shield-non-us': label(11, 10, roadText),
  'highway-shield-us-interstate': label(11, 10, roadText),
  road_shield_us: label(12, 10, roadText),
  airport: label(11, 12, roadText),

  // Rail and stations
  railway_transit: { minzoom: 16, paint: { 'line-color': rail, 'line-width': 1 } },
  railway_transit_dashline: { minzoom: 16, paint: { 'line-color': land, 'line-width': 0.5 } },
  railway_service: { minzoom: 16, paint: { 'line-color': rail, 'line-width': 1 } },
  railway_service_dashline: { minzoom: 16, paint: { 'line-color': land, 'line-width': 0.5 } },
  railway: { minzoom: 13, paint: { 'line-color': rail, 'line-width': 1.4 } },
  railway_dashline: { minzoom: 13, paint: { 'line-color': land, 'line-width': 0.65 } },
  'station-name': label(13, 11, '#586467', 0.02),

  // Boundaries, settlements, districts, and landmarks
  boundary_3: { minzoom: 8, paint: { 'line-color': boundary } },
  boundary_2: { paint: { 'line-color': boundary } },
  boundary_disputed: { paint: { 'line-color': boundary } },
  label_other: label(8, ['interpolate', ['linear'], ['zoom'], 8, 9, 12, 10], '#52605b', 0.1),
  label_village: label(9, ['interpolate', ['linear'], ['zoom'], 9, 10, 12, 12], '#323c38'),
  label_town: label(6, ['interpolate', ['linear'], ['zoom'], 7, 12, 11, 14], '#323c38'),
  label_state: { ...label(5, ['interpolate', ['linear'], ['zoom'], 5, 10, 8, 14], '#52605b', 0.16), maxzoom: 8 },
  label_city: { ...label(3, ['interpolate', ['linear'], ['zoom'], 4, 11, 7, 13, 11, 17], '#323c38'), maxzoom: 13 },
  label_city_capital: { ...label(3, ['interpolate', ['linear'], ['zoom'], 4, 12, 7, 14, 11, 19], '#323c38'), maxzoom: 13 },
  label_country_3: { ...label(2, ['interpolate', ['linear'], ['zoom'], 3, 9, 7, 17], '#323c38'), maxzoom: 9 },
  label_country_2: { ...label(0, ['interpolate', ['linear'], ['zoom'], 2, 9, 5, 17], '#323c38'), maxzoom: 9 },
  label_country_1: { ...label(0, ['interpolate', ['linear'], ['zoom'], 1, 9, 4, 17], '#323c38'), maxzoom: 9 },
  'district-name': label(12.5, ['interpolate', ['linear'], ['zoom'], 13, 11, 17, 13], '#62706a', 0.16),
  'landmark-name': {
    ...label(13, 11, '#60686b', 0.02),
    layout: {
      'text-size': 11,
      'text-letter-spacing': 0.02,
      // The layer's filter already limits worship sites to cathedrals. Give them first placement.
      'symbol-sort-key': ['match', ['get', 'class'], ['cathedral', 'place_of_worship'], 0, 1],
      'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'],
      'text-radial-offset': 1.3,
    },
  },
}
