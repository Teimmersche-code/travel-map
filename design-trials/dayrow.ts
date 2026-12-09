import { LngLatBounds, Map as MapLibreMap, Marker } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import '../src/ui/theme.css'
import { dayColors } from '../src/days/schedule'
import { buildStyle } from '../src/map/style'
import './dayrow.css'

const navIcons = {
  back: 'M19 12H5m7-7-7 7 7 7',
  pencil: 'M4 20l4.5-1 11-11a2.1 2.1 0 0 0-3-3l-11 11L4 20Zm10-12 3 3',
  check: 'm5 12 4.5 4.5L19 7',
  sliders: 'M4 7h7m4 0h5M11 4v6M4 17h5m4 0h7M13 14v6',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.1M4 12h.1M4 18h.1',
  previous: 'm15 6-6 6 6 6',
  next: 'm9 6 6 6-6 6',
  close: 'm6 6 12 12M6 18 18 6',
}

const categories = {
  sight: ['景點', 'M1.5 6 8 2l6.5 4H1.5ZM3 13.5h10M4 6v7.5M8 6v7.5M12 6v7.5'],
  food: ['餐廳', 'M2.5 2v4a2.25 2.25 0 0 0 4.5 0V2M4.75 2v12M12 14V2c-1.75 1.2-2.5 3.2-2.5 6H12'],
  cafe: ['咖啡廳', 'M2.5 5h9v4a3 3 0 0 1-3 3h-3a3 3 0 0 1-3-3V5ZM11.5 5.5h1a1.75 1.75 0 1 1 0 3.5h-1M1.5 14h11M5.5 1.75v1M8.5 1.75v1'],
  shop: ['購物', 'M3 5h10l1 9H2l1-9ZM5.5 6.5V4a2.5 2.5 0 0 1 5 0v2.5'],
  station: ['車站', 'M5 2h6a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM3 7.5h10M5.5 9.75h.1m4.8 0h.1M5.5 12l-2 2.25M10.5 12l2 2.25'],
  other: ['其他', 'M3.5 8h.1M8 8h.1m4.3 0h.1'],
}

type Coordinates = [number, number]
type Stop = [name: string, lng: number, lat: number]
type Place = { id: string; name: string; coordinates: Coordinates } & (
  { number: number; color: string; time: string } | { category: keyof typeof categories }
)

// The coordinates are only for placing fictional stops on the Salzburg basemap.
const sampleDays: [title: string, stops: Stop[]][] = [
  ['河畔初探', [
    ['霧丘露臺', 13.0401, 47.8045], ['折光廊', 13.0468, 47.8033],
    ['紙船拱門', 13.0438, 47.8002], ['拾風花臺', 13.0396, 47.7971],
  ]],
  ['晨光小徑', [
    ['松墨石階', 13.0545, 47.8058], ['雲線展間', 13.0521, 47.8009], ['露珠長廊', 13.0556, 47.7970],
  ]],
  ['遠山留白', []],
  ['鐘影街區', [
    ['灰藍鐘樓', 13.0374, 47.8091], ['微風書廊', 13.0435, 47.8111],
  ]],
  ['白嶺舊城與星砂要塞的半日散步', [
    ['星砂石門', 13.0495, 47.7961], ['栗光坡道', 13.0455, 47.7931],
    ['月輪階梯', 13.0424, 47.7943], ['楓影小廣場', 13.0405, 47.7916], ['晴川亭', 13.0479, 47.7903],
  ]],
  ['松果坡', [
    ['曙線木橋', 13.0322, 47.7968], ['松果望臺', 13.0301, 47.7930], ['麥絮水庭', 13.0349, 47.7907],
  ]],
  ['橙霧與薄荷花園', [
    ['橙霧花圃', 13.0350, 47.8049], ['薄荷拱廊', 13.0321, 47.8012], ['鳥語陶室', 13.0367, 47.8008],
  ]],
  ['晚鐘散步', [
    ['晚鐘木臺', 13.0609, 47.8007], ['浮雲階', 13.0588, 47.7948], ['田羽小徑', 13.0629, 47.7919],
  ]],
  ['最後一杯', [
    ['折月咖啡', 13.0509, 47.8086], ['暮光長椅', 13.0535, 47.8124],
  ]],
  ['湖區一日遊', [
    ['湖風木棧', 13.0613, 47.8091], ['石帆水岸', 13.0654, 47.8058],
  ]],
  ['下雨備案：博物館', [
    ['白線博物室', 13.0322, 47.8113], ['雨聲展示間', 13.0286, 47.8074],
  ]],
]

const days = sampleDays.map(([title, stops], index) => {
  const date = index < 9 ? `5/${index + 8}（${'五六日一二三四五六'[index]}）` : ''
  const color = dayColors[index]
  return {
    title, date, color, label: date + title,
    places: stops.map(([name, lng, lat], stopIndex): Place => ({
      id: `${index}-${stopIndex}`, name, coordinates: [lng, lat],
      number: stopIndex + 1, color, time: ['09:00', '10:20', '11:40', '13:20', '14:45'][stopIndex],
    })),
  }
})
type Day = typeof days[number]

const sampleCandidates: [keyof typeof categories, ...Stop][] = [
  ['sight', '光影門廊', 13.0420, 47.8022], ['food', '椒月食堂', 13.0459, 47.7995],
  ['cafe', '豆雨咖啡', 13.0376, 47.7955], ['shop', '折頁小舖', 13.0494, 47.8015],
  ['station', '晨霧候車亭', 13.0434, 47.8065], ['other', '拾光會面處', 13.0341, 47.7868],
]
const candidates = sampleCandidates.map(([category, name, lng, lat]): Place =>
  ({ id: category, category, name, coordinates: [lng, lat] }))
const allPlaces = [...days.flatMap(day => day.places), ...candidates]

type Version = 'current' | 'short' | 'h'
type FontSize = 'standard' | 'large'
type Filter = 'all' | 'candidates' | number
type Snap = 'collapsed' | 'half' | 'full'

const root = document.documentElement
const workspace = document.querySelector<HTMLElement>('#workspace')!
const mapContainer = document.querySelector<HTMLElement>('#map')!
const mapError = document.querySelector<HTMLElement>('#map-error')!
const header = document.querySelector<HTMLElement>('#trip-header')!
const panel = document.querySelector<HTMLElement>('#panel')!
const panelGrip = document.querySelector<HTMLButtonElement>('#panel-grip')!
const edit = document.querySelector<HTMLButtonElement>('#edit')!
const editingLabel = document.querySelector<HTMLElement>('#editing-label')!
const chipBar = document.querySelector<HTMLElement>('#chips')!
const segments = document.querySelector<HTMLElement>('#segments')!
const middle = document.querySelector<HTMLElement>('#middle')!
const middleDay = document.querySelector<HTMLButtonElement>('#middle-day')!
const previous = document.querySelector<HTMLButtonElement>('#previous')!
const next = document.querySelector<HTMLButtonElement>('#next')!
const places = document.querySelector<HTMLElement>('#places')!
const placeList = document.querySelector<HTMLElement>('#place-list')!
const preferenceToggle = document.querySelector<HTMLButtonElement>('#preferences-toggle')!
const preferences = document.querySelector<HTMLElement>('#preferences')!
const overview = document.querySelector<HTMLDialogElement>('#overview')!
const overviewSurface = document.querySelector<HTMLElement>('#overview-surface')!
const overviewScroll = document.querySelector<HTMLElement>('#overview-scroll')!
const overviewDays = document.querySelector<HTMLElement>('#overview-days')!
const overviewGrip = document.querySelector<HTMLButtonElement>('#overview-grip')!
const addDay = document.querySelector<HTMLButtonElement>('#add-day')!
const notice = document.querySelector<HTMLElement>('#overview-notice')!
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')

function readPreference(key: string) {
  try { return localStorage.getItem(`dayrow.${key}`) } catch { return null }
}

function savePreference(key: string, value: string) {
  try { localStorage.setItem(`dayrow.${key}`, value) } catch { /* The trial also works with storage blocked. */ }
}

const savedVersion = readPreference('version')
let version: Version = savedVersion === 'short' || savedVersion === 'h' ? savedVersion : 'current'
let size: FontSize = readPreference('size') === 'large' ? 'large' : 'standard'
let editing = false
let filter: Filter = 'all'
let lastDay = 0
let selectedPlace: string | undefined
let snap: Snap = 'half'
let heights: Record<Snap, number>
let map: MapLibreMap | undefined
let noticeTimer: number | undefined
let overviewTrigger: HTMLElement | undefined

function icon(path: string, units = 24) {
  return `<svg viewBox="0 0 ${units} ${units}" aria-hidden="true" fill="none" stroke="currentColor"
    stroke-width="${units === 16 ? 1.3 : 1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`
}

for (const button of document.querySelectorAll<HTMLElement>('[data-icon]')) {
  button.innerHTML = icon(navIcons[button.dataset.icon as keyof typeof navIcons])
}

const dot = '<span class="day-dot" aria-hidden="true"></span>'
const unscheduled = (day: Day) => day.date ? '' : 'unscheduled'
const dayButton = (day: Day, index: number) => {
  const label = version === 'short' ? day.date.split('（')[0] || day.title.slice(0, 4) + '…' : day.label
  return `<button type="button" data-filter="${index}" aria-label="${day.label}" class="${unscheduled(day)}"
    style="--day-color:${day.color}">${dot}${label}</button>`
}

function renderChips() {
  chipBar.innerHTML = `<button type="button" data-filter="all">全部</button>
    ${days.map(dayButton).join('')}
    <button type="button" data-filter="candidates">候選清單</button>
    <button type="button" id="add-chip" ${version !== 'current' || !editing ? 'hidden' : ''}>＋ 天數</button>`
}

function renderDayRow(reveal = false) {
  for (const button of document.querySelectorAll<HTMLElement>('#day-row [data-filter]')) {
    button.setAttribute('aria-pressed', String(button.dataset.filter === String(filter)))
  }
  const isDay = typeof filter === 'number'
  const day = days[lastDay]
  middle.toggleAttribute('data-selected', isDay)
  middle.classList.toggle('unscheduled', !day.date)
  middle.style.setProperty('--day-color', day.color)
  middleDay.querySelector('.segment-date')!.textContent = day.date
  middleDay.querySelector('.segment-title')!.textContent = day.title
  middleDay.setAttribute('aria-label', isDay ? `開啟天數總覽，目前為${day.label}` : `切到${day.label}`)
  middleDay.setAttribute('aria-pressed', String(isDay))
  if (isDay) middleDay.setAttribute('aria-haspopup', 'dialog')
  else middleDay.removeAttribute('aria-haspopup')
  previous.hidden = lastDay === 0
  next.hidden = lastDay === days.length - 1
  if (reveal && version === 'short') {
    chipBar.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }
}

function placeFace(place: Place) {
  const day = 'number' in place
  return `<span class="marker-face${day ? '' : ' candidate'}" aria-hidden="true"
    ${day ? `style="--day-color:${place.color}"` : ''}>
    <svg class="marker-outline" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="11.15"/>
      <path d="M12 .85A11.15 11.15 0 0 1 19.35 20.38L12 28l-7.35-7.62A11.15 11.15 0 0 1 12 .85Z"/>
    </svg>
    ${day ? `<span class="marker-number">${place.number}</span>` :
    `<span class="marker-symbol">${icon(categories[place.category][1], 16)}</span>`}
  </span>`
}

function placeLabel(place: Place) {
  return 'category' in place ? `${place.name}，${categories[place.category][0]}` : `${place.number} ${place.name} ${place.time}`
}

function placeRow(place: Place) {
  return `<button class="place-row" type="button" data-place="${place.id}" aria-label="${placeLabel(place)}" aria-pressed="false">
    ${placeFace(place)}<span class="place-name">${place.name}</span>
    ${'time' in place ? `<small class="place-time">${place.time}</small>` : ''}
  </button>`
}

function dayHeading(day: Day) {
  return `<div class="day-heading"><h2>${day.label}</h2><small>${day.places.length} 個地點</small></div>`
}

function renderPlaces() {
  if (filter === 'all') {
    placeList.innerHTML = days.map(day => dayHeading(day) + day.places.map(placeRow).join('')).join('') +
      `<div class="day-heading"><h2>候選清單</h2><small>${candidates.length} 個地點</small></div>` +
      candidates.map(placeRow).join('')
  } else if (filter === 'candidates') {
    placeList.innerHTML = candidates.map(placeRow).join('')
  } else {
    const day = days[filter]
    const content = day.places.length ? day.places.map(placeRow).join('') : '<p class="empty-day">這天還沒有地點</p>'
    placeList.innerHTML = (version === 'short' ? dayHeading(day) : '') + content
  }
  renderPlaceSelection()
}

const visiblePlaces = () => filter === 'all' ? allPlaces : filter === 'candidates' ? candidates : days[filter].places
const markerEntries = new Map<string, { button: HTMLButtonElement; marker: Marker; layer: number }>()

function renderPlaceSelection() {
  for (const button of placeList.querySelectorAll<HTMLButtonElement>('[data-place]')) {
    button.setAttribute('aria-pressed', String(button.dataset.place === selectedPlace))
  }
  for (const [id, { button, layer }] of markerEntries) {
    button.setAttribute('aria-pressed', String(id === selectedPlace))
    button.style.zIndex = String(id === selectedPlace ? allPlaces.length + 1 : layer)
  }
}

function togglePlace(id: string) {
  selectedPlace = selectedPlace === id ? undefined : id
  renderPlaceSelection()
}

function renderMarkers() {
  if (!map) return
  const visible = new Set(visiblePlaces().map(place => place.id))
  for (const [id, { marker, button }] of markerEntries) {
    if (visible.has(id)) {
      if (!button.isConnected) marker.addTo(map)
    } else if (button.isConnected) marker.remove()
  }
  renderPlaceSelection()
}

function measurePanel() {
  const safeBottom = parseFloat(getComputedStyle(panel).paddingBottom)
  const safeTop = header.offsetTop - 8
  const full = Math.max(122, Math.min(577, workspace.clientHeight - safeTop - 166))
  heights = { collapsed: Math.min(full, Math.max(122, 100 + safeBottom)), half: Math.min(371, full), full }
  for (const [key, height] of Object.entries(heights)) workspace.style.setProperty(`--${key}`, `${height}px`)
}

function fitMap(animate: boolean) {
  if (!map) return
  const stops = visiblePlaces()
  map.stop()
  if (!stops.length) return
  const bounds = new LngLatBounds()
  for (const { coordinates } of stops) bounds.extend(coordinates)
  const camera = map.cameraForBounds(bounds, {
    padding: { top: header.offsetTop + header.offsetHeight + 24, right: 58, bottom: heights[snap] + 38, left: 30 },
    maxZoom: 16,
  })
  if (camera) map.easeTo({ ...camera, duration: animate && !reduceMotion.matches ? 140 : 0 })
}

function showMapError() {
  mapContainer.setAttribute('aria-busy', 'false')
  mapError.hidden = false
}

function startMap() {
  try {
    const style = buildStyle()
    // Use the two public OpenFreeMap assets that back the bundled production style.
    style.glyphs = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf'
    style.sprite = 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm'
    map = new MapLibreMap({
      container: mapContainer, style, center: [13.0445, 47.8002], zoom: 13,
      fadeDuration: 0, attributionControl: false, doubleClickZoom: false, renderWorldCopies: false,
    })
    const ordered = [...allPlaces].sort((a, b) => b.coordinates[1] - a.coordinates[1])
    for (const [layer, place] of ordered.entries()) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'marker-button'
      button.dataset.place = place.id
      button.setAttribute('aria-label', placeLabel(place))
      button.innerHTML = placeFace(place)
      button.addEventListener('click', event => { event.stopPropagation(); togglePlace(place.id) })
      markerEntries.set(place.id, { button, marker: new Marker({ element: button }).setLngLat(place.coordinates), layer })
    }
    map.on('zoom', () => mapContainer.toggleAttribute('data-zoomed-out', map!.getZoom() <= 12))
    map.on('movestart', () => mapContainer.setAttribute('aria-busy', 'true'))
    map.on('idle', () => mapContainer.setAttribute('aria-busy', 'false'))
    map.on('error', event => {
      showMapError()
      console.error(event.error)
    })
    map.on('click', () => {
      if (selectedPlace) togglePlace(selectedPlace)
    })
    renderMarkers()
    fitMap(false)
  } catch (error) {
    showMapError()
    console.error(error)
  }
}

function choose(filterToShow: Filter) {
  if (filter === filterToShow) return
  filter = filterToShow
  if (typeof filter === 'number') lastDay = filter
  selectedPlace = undefined
  renderDayRow(true)
  renderPlaces()
  places.scrollTop = 0
  renderMarkers()
  fitMap(true)
}

function renderPreferences() {
  root.dataset.version = version
  root.dataset.fontSize = size
  for (const button of preferences.querySelectorAll<HTMLElement>('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.version === version || button.dataset.size === size))
  }
}

function setPreferencesOpen(open: boolean) {
  preferenceToggle.setAttribute('aria-expanded', String(open))
  preferences.hidden = !open
}

preferenceToggle.addEventListener('click', () => setPreferencesOpen(preferences.hidden))
document.addEventListener('click', event => {
  if (!preferences.hidden && !(event.target as Element).closest('#trial-controls')) setPreferencesOpen(false)
})
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !preferences.hidden) {
    setPreferencesOpen(false)
    preferenceToggle.focus()
  }
})
preferences.addEventListener('click', event => {
  const button = (event.target as Element).closest('button')
  if (!button) return
  if (button.dataset.version) {
    version = button.dataset.version as Version
    savePreference('version', version)
    renderChips()
    renderPlaces()
  } else {
    size = button.dataset.size as FontSize
    savePreference('size', size)
  }
  renderPreferences()
  renderDayRow(true)
})

edit.addEventListener('click', () => {
  editing = !editing
  header.classList.toggle('is-editing', editing)
  edit.innerHTML = icon(editing ? navIcons.check : navIcons.pencil)
  edit.setAttribute('aria-pressed', String(editing))
  editingLabel.hidden = !editing
  chipBar.querySelector<HTMLButtonElement>('#add-chip')!.hidden = version !== 'current' || !editing
})

document.querySelector('#day-row')!.addEventListener('click', event => {
  const target = (event.target as Element).closest<HTMLButtonElement>('[data-filter]')
  if (!target) return
  const id = target.dataset.filter
  choose(id === 'all' || id === 'candidates' ? id : Number(id))
})
placeList.addEventListener('click', event => {
  const id = (event.target as Element).closest<HTMLElement>('[data-place]')?.dataset.place
  if (id) togglePlace(id)
})
middleDay.addEventListener('click', () => {
  if (typeof filter === 'number') openOverview(middleDay)
  else choose(lastDay)
})
for (const [step, offset] of [[previous, -1], [next, 1]] as const) {
  step.addEventListener('click', () => {
    choose(lastDay + offset)
    if (step.hidden && document.activeElement === step) middleDay.focus()
  })
}

function overviewGroup(label: string, scheduled: boolean) {
  return `<section class="overview-group"><h3>${label}</h3>${days.map((day, index) => {
    if (Boolean(day.date) !== scheduled) return ''
    return `<button type="button" class="overview-day" data-day="${index}" style="--day-color:${day.color}">
      ${dot}${day.date ? `<span class="overview-date">${day.date}</span>` : ''}
      <span class="overview-name">${day.title}</span><small class="overview-count">${day.places.length} 個</small>
    </button>`
  }).join('')}</section>`
}

function openOverview(trigger: HTMLElement) {
  overviewTrigger = trigger
  overviewDays.innerHTML = overviewGroup('已排日期', true) + overviewGroup('未排日期', false)
  if (typeof filter === 'number') overviewDays.querySelector(`[data-day="${filter}"]`)?.setAttribute('aria-current', 'true')
  addDay.hidden = !editing
  overview.showModal()
  overviewScroll.scrollTop = 0
  const active = overviewDays.querySelector('[aria-current="true"]')
  active?.scrollIntoView({ block: 'nearest' })
}

document.querySelector<HTMLButtonElement>('#open-overview')!.addEventListener('click', event =>
  openOverview(event.currentTarget as HTMLElement))
document.querySelector('#close-overview')!.addEventListener('click', () => overview.close())
overview.addEventListener('click', event => { if (event.target === overview) overview.close() })
overview.addEventListener('close', () => {
  window.clearTimeout(noticeTimer)
  notice.hidden = true
  overviewTrigger?.focus({ preventScroll: true })
})
overviewDays.addEventListener('click', event => {
  const day = (event.target as Element).closest<HTMLElement>('[data-day]')
  if (!day) return
  choose(Number(day.dataset.day))
  overview.close()
})
addDay.addEventListener('click', () => {
  notice.hidden = false
  window.clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => { notice.hidden = true }, 1500)
})

// Both handles capture only their own gesture so the adjacent lists keep native scrolling.
function bindGrip(button: HTMLButtonElement, move: (dy: number) => void,
  release: (dy: number, canceled: boolean) => void, tap: () => void) {
  let drag: { pointer: number; y: number; moved: boolean } | undefined
  let suppressClick = false
  button.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return
    drag = { pointer: event.pointerId, y: event.clientY, moved: false }
    suppressClick = false
    button.setPointerCapture(event.pointerId)
  })
  button.addEventListener('pointermove', event => {
    if (drag?.pointer !== event.pointerId) return
    const dy = event.clientY - drag.y
    drag.moved ||= Math.abs(dy) > 5
    if (drag.moved) move(dy)
  })
  const end = (event: PointerEvent) => {
    if (drag?.pointer !== event.pointerId) return
    const { moved, y } = drag
    drag = undefined
    suppressClick = moved
    if (moved) release(event.clientY - y, event.type !== 'pointerup')
  }
  button.addEventListener('pointerup', end)
  button.addEventListener('pointercancel', end)
  button.addEventListener('lostpointercapture', end)
  button.addEventListener('click', event => {
    if (!suppressClick || event.detail === 0) tap()
    suppressClick = false
  })
}

const snaps: Snap[] = ['collapsed', 'half', 'full']
function setSnap(nextSnap: Snap) {
  snap = nextSnap
  workspace.dataset.snap = snap
  panel.dataset.snap = snap
  workspace.removeAttribute('data-dragging')
  workspace.style.removeProperty('--drag-height')
  fitMap(true)
}

let dragStartHeight = 0
bindGrip(panelGrip, dy => {
  if (!workspace.hasAttribute('data-dragging')) dragStartHeight = panel.offsetHeight
  workspace.setAttribute('data-dragging', '')
  const height = Math.min(heights.full, Math.max(heights.collapsed, dragStartHeight - dy))
  workspace.style.setProperty('--drag-height', `${height}px`)
}, (dy, canceled) => {
  const closest = snaps.reduce((best, candidate) =>
    Math.abs(heights[candidate] - panel.offsetHeight) < Math.abs(heights[best] - panel.offsetHeight) ? candidate : best, snap)
  const adjacent = snaps[snaps.indexOf(snap) + (dy < 0 ? 1 : -1)]
  setSnap(canceled ? snap : closest === snap && Math.abs(dy) > 36 ? adjacent ?? snap : closest)
}, () => setSnap(snaps[(snaps.indexOf(snap) + 1) % snaps.length]))

bindGrip(overviewGrip, dy => {
  overviewSurface.style.translate = `0 ${Math.max(0, dy)}px`
}, (dy, canceled) => {
  overviewSurface.style.removeProperty('translate')
  if (!canceled && dy > 40) overview.close()
}, () => overview.close())

renderPreferences()
renderChips()
renderDayRow()
renderPlaces()
measurePanel()
startMap()
window.addEventListener('resize', () => {
  measurePanel()
  map?.resize()
  fitMap(false)
})
