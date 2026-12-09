import { LngLat, Map as MapLibreMap, Marker } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import '../src/ui/theme.css'
import { dayColors } from '../src/days/schedule'
import { buildStyle } from '../src/map/style'
import { layerTuning } from '../src/map/style-config'
import './markers.css'

const icons = {
  sight: { label: '景點', path: 'M1.5 6 8 2l6.5 4H1.5ZM3 13.5h10M4 6v7.5M8 6v7.5M12 6v7.5' },
  food: { label: '餐廳', path: 'M2.5 2v4a2.25 2.25 0 0 0 4.5 0V2M4.75 2v12M12 14V2c-1.75 1.2-2.5 3.2-2.5 6H12' },
  cafe: { label: '咖啡廳', path: 'M2.5 5h9v4a3 3 0 0 1-3 3h-3a3 3 0 0 1-3-3V5ZM11.5 5.5h1a1.75 1.75 0 1 1 0 3.5h-1M1.5 14h11M5.5 1.75v1M8.5 1.75v1' },
  shop: { label: '購物', path: 'M3 5h10l1 9H2l1-9ZM5.5 6.5V4a2.5 2.5 0 0 1 5 0v2.5' },
  station: { label: '車站', path: 'M5 2h6a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM3 7.5h10M5.5 9.75h.1m4.8 0h.1M5.5 12l-2 2.25M10.5 12l2 2.25' },
  other: { label: '其他', path: 'M3.5 8h.1M8 8h.1m4.3 0h.1' },
  lodging: { label: '住宿', path: 'M1.75 7.5 8 2l6.25 5.5M3.5 6v7.5h9V6M6.75 13.5v-4h2.5v4' },
}

type Icon = keyof typeof icons
type Appearance =
  | { kind: 'day'; number: number; color: string }
  | { kind: 'lodging' }
  | { kind: 'candidate'; category: Icon }
type Place = Appearance & { id: string; name: string; coordinates: [number, number] }

const dayOne = dayColors[6]
const dayTwo = dayColors[9]
const overview: [number, number] = [13.0445, 47.8002]
const cluster: [number, number] = [13.04445, 47.79985]

const places: Place[] = [
  { id: 'day1-1', name: '霧丘露臺', coordinates: [13.0401, 47.8045], kind: 'day', number: 1, color: dayOne },
  { id: 'day1-2', name: '折光廊', coordinates: [13.0468, 47.8033], kind: 'day', number: 2, color: dayOne },
  { id: 'day1-3', name: '紙船拱門', coordinates: [13.04380, 47.80022], kind: 'day', number: 3, color: dayOne },
  { id: 'day1-4', name: '拾風花臺', coordinates: [13.0396, 47.7971], kind: 'day', number: 4, color: dayOne },
  { id: 'day1-5', name: '月輪階梯', coordinates: [13.0435, 47.7947], kind: 'day', number: 5, color: dayOne },
  { id: 'day2-1', name: '松墨石階', coordinates: [13.0485, 47.8058], kind: 'day', number: 1, color: dayTwo },
  { id: 'day2-2', name: '雲線展間', coordinates: [13.04512, 47.80025], kind: 'day', number: 2, color: dayTwo },
  { id: 'day2-3', name: '露珠長廊', coordinates: [13.0476, 47.7977], kind: 'day', number: 3, color: dayTwo },
  { id: 'day2-4', name: '琉璃望臺', coordinates: [13.0507, 47.7958], kind: 'day', number: 4, color: dayTwo },
  { id: 'lodging', name: '星階小屋', coordinates: cluster, kind: 'lodging' },
  { id: 'sight', name: '光影門廊', coordinates: [13.0420, 47.8022], kind: 'candidate', category: 'sight' },
  { id: 'food', name: '椒月食堂', coordinates: [13.04475, 47.79948], kind: 'candidate', category: 'food' },
  { id: 'cafe', name: '豆雨咖啡', coordinates: [13.04406, 47.79965], kind: 'candidate', category: 'cafe' },
  { id: 'shop', name: '折頁小舖', coordinates: [13.04945, 47.80145], kind: 'candidate', category: 'shop' },
  { id: 'station', name: '晨霧候車亭', coordinates: [13.0434, 47.8064], kind: 'candidate', category: 'station' },
  { id: 'other', name: '拾光會面處', coordinates: [13.0416, 47.7960], kind: 'candidate', category: 'other' },
]

const isLodging = (item: Appearance) => item.kind === 'lodging' || (item.kind === 'candidate' && item.category === 'lodging')

function markerFace(item: Appearance) {
  const face = document.createElement('span')
  const square = isLodging(item)
  face.className = 'marker-face'
  face.classList.toggle('is-lodging', square)
  face.classList.toggle('is-candidate', item.kind === 'candidate')
  face.setAttribute('aria-hidden', 'true')
  const rest = square ? '<rect class="rest-shape" x=".85" y=".85" width="22.3" height="22.3" rx="5.15"/>' :
    '<circle class="rest-shape" cx="12" cy="12" r="11.15"/>'
  const selected = square ?
    'M6 .85h12A5.15 5.15 0 0 1 23.15 6v12A5.15 5.15 0 0 1 18 23.15h-1.5L12 28l-4.5-4.85H6A5.15 5.15 0 0 1 .85 18V6A5.15 5.15 0 0 1 6 .85Z' :
    'M12 .85A11.15 11.15 0 0 1 19.35 20.38L12 28l-7.35-7.62A11.15 11.15 0 0 1 12 .85Z'
  face.innerHTML = `<svg class="marker-outline" viewBox="0 0 24 24">${rest}<path class="selected-shape" d="${selected}"/></svg>`
  if (item.kind === 'day') {
    face.style.setProperty('--marker-color', item.color)
    const number = document.createElement('span')
    number.className = 'marker-number'
    number.textContent = String(item.number)
    face.append(number)
  } else {
    const { path } = icons[item.kind === 'lodging' ? 'lodging' : item.category]
    const symbol = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    symbol.classList.add('marker-symbol')
    symbol.setAttribute('viewBox', '0 0 16 16')
    symbol.innerHTML = `<path d="${path}"/>`
    face.append(symbol)
  }
  return face
}

function showIconSheet() {
  const sheet = document.querySelector<HTMLElement>('#icons')!
  sheet.innerHTML = `<h1>地圖標記圖示</h1>
    <p>標準尺寸放大顯示</p>
    <table>
      <thead><tr><th scope="col">分類</th><th scope="col">一般</th><th scope="col">選取中</th></tr></thead>
      <tbody></tbody>
    </table>`
  const rows: [string, Appearance][] = [
    ...Object.entries(icons).map(([category, { label }]): [string, Appearance] => [
      category === 'lodging' ? '候選住宿' : label, { kind: 'candidate', category: category as Icon },
    ]),
    ['已安排住宿', { kind: 'lodging' }],
    ['第 1 天地點', { kind: 'day', number: 3, color: dayOne }],
  ]
  const table = sheet.querySelector('tbody')!
  for (const [label, appearance] of rows) {
    const row = table.insertRow()
    const heading = document.createElement('th')
    heading.scope = 'row'
    heading.textContent = label
    row.append(heading)
    const rest = markerFace(appearance)
    const selected = markerFace(appearance)
    selected.dataset.selected = ''
    row.insertCell().append(rest)
    row.insertCell().append(selected)
  }
  sheet.hidden = false
}

function readCenter(value: string | null, fallback: [number, number]) {
  const [lng, lat, ...rest] = value?.split(',').map(part => part.trim() === '' ? NaN : Number(part)) ?? []
  return Math.abs(lng) <= 180 && Math.abs(lat) <= 85 && rest.length === 0 ? new LngLat(lng, lat) : fallback
}

function showMap(params: URLSearchParams) {
  const container = document.querySelector<HTMLElement>('#map')!
  const old = params.get('style') === 'old'
  const zoom = Number(params.get('zoom') || 14)
  const initialZoom = Number.isFinite(zoom) && zoom >= 0 && zoom <= 22 ? zoom : 14
  const center = readCenter(params.get('center'), initialZoom >= 16 ? cluster : overview)
  const attribution = [
    '<a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a>',
    '<a href="https://openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a>',
    '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>',
  ].join(' · ')
  const background = layerTuning.background.paint?.['background-color']
  if (typeof background === 'string') container.style.backgroundColor = background
  container.hidden = false
  // Reuse the production style and online source, including the bundled glyphs and sprites.
  const map = new MapLibreMap({
    container, style: buildStyle(), center, zoom: initialZoom, fadeDuration: 0,
    attributionControl: { compact: false, customAttribution: attribution },
  })
  const northToSouth = [...places].sort((a, b) => b.coordinates[1] - a.coordinates[1])
  const ordered = old ? places : northToSouth
  let selection = params.get('selected')

  const entries = ordered.map((place, index) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.place = place.id
    button.setAttribute('aria-label', place.name)
    if (old) {
      button.className = 'trip-marker'
      if (place.kind === 'candidate') button.classList.add('candidate-marker')
      if (place.kind === 'lodging') button.classList.add('lodging-marker')
      if (place.kind === 'day') {
        button.textContent = String(place.number)
        button.style.setProperty('--marker-color', place.color)
      }
    } else {
      button.className = 'trial-marker'
      button.append(markerFace(place))
    }
    button.addEventListener('click', event => {
      event.stopPropagation()
      selection = selection === place.id ? null : place.id
      updateMarkers()
    })
    const marker = new Marker({ element: button, draggable: false }).setLngLat(place.coordinates).addTo(map)
    const stack = (isLodging(place) ? places.length : 0) + index + 1
    return { place, marker, button, stack }
  })

  function updateMarkers() {
    container.toggleAttribute('data-compact', !old && map.getZoom() <= 12)
    for (const { place, marker, button, stack } of entries) {
      const selected = selection === place.id
      button.setAttribute('aria-pressed', String(selected))
      if (old) continue
      button.style.zIndex = String(stack + (selected ? 2 * places.length : 0))
      // The face is 24 SVG units high and the pin's tip ends at y=28.
      const offset = selected ? button.firstElementChild!.getBoundingClientRect().height * (28 - 12) / 24 : 0
      marker.setOffset([0, -offset])
    }
  }

  updateMarkers()
  map.on('zoom', () => {
    if (!old && container.hasAttribute('data-compact') !== (map.getZoom() <= 12)) updateMarkers()
  })
  map.on('click', () => {
    selection = null
    updateMarkers()
  })
  map.on('error', event => {
    const message = document.querySelector<HTMLElement>('#map-error')!
    message.dataset.detail = event.error.message
    message.hidden = false
  })
  map.on('idle', () => {
    if (map.loaded() && map.areTilesLoaded() && map.queryRenderedFeatures().some(feature => feature.source === 'openmaptiles')) {
      container.setAttribute('aria-busy', 'false')
    }
  })
}

const params = new URLSearchParams(location.search)
document.documentElement.dataset.fontSize = params.get('size') === 'large' ? 'large' : 'standard'
if (params.get('view') === 'icons') showIconSheet()
else showMap(params)
