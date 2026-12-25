import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { FileSource, PMTiles } from 'pmtiles'
import { preview } from 'vite'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { Bytes, doc, getDoc, Timestamp, updateDoc, writeBatch } from 'firebase/firestore'
import { encodePolyline } from '../src/legs/polyline.ts'
import { verifyFix2 } from './pr7b-fix2-checks.mjs'
import { verifyFix3A } from './pr7b-fix3-a-checks.mjs'
import { verifyFix3B } from './pr7b-fix3-b-checks.mjs'
import { verifyFix3C } from './pr7b-fix3-c-checks.mjs'
import { verifyFix4A } from './pr7b-fix4-a-checks.mjs'
import { verifyFix4C } from './pr7b-fix4-c-checks.mjs'
import { verifyFix4D } from './pr7b-fix4-d-checks.mjs'
import { verifyFix4B } from './pr7b-fix4-b-checks.mjs'
import { verifyFix5Mobile, verifyFix5Invite, verifyFix5Wide } from './pr7b-fix5-checks.mjs'
import { checkLayout } from './pr7b-fix2-checks.mjs'

// Run against a freshly built app with the Auth and Firestore Emulators.
// Optional arguments: local Salzburg basemap, previous build root for the label comparison.
// Use --only=file.png,other.png to run the checks and capture selected files.
const port = Number(process.env.TRAVEL_MAP_TEST_PORT ?? 5173)
const origin = `http://localhost:${port}`
const output = 'docs/screenshots/pr7b/'
const projectId = 'demo-travel-map'
const tripId = `pr7b-${randomUUID()}`
const archiveId = `${tripId}-archive`
const emptyId = `${tripId}-empty`
const noDaysId = `${tripId}-no-days`
const noCandidatesId = `${tripId}-no-candidates`
const longId = `${tripId}-long`
const apiKey = (await readFile('src/firebase/config.ts', 'utf8')).match(/apiKey: '([^']+)'/)[1]
const args = process.argv.slice(2)
const [basemapPath = 'dist-tiles/salzburg.pmtiles', baselineRoot] = args.filter(arg => !arg.startsWith('--'))
const bytes = await readFile(basemapPath)
const stage = args.find(arg => arg.startsWith('--stage='))?.slice(8) ?? 'b'
const fix3A = stage === 'fix3-a'
const fix3B = stage === 'fix3-b'
const bfix = stage === 'fix3-c-bfix'
const cfix = stage === 'fix3-d-cfix'
const fix3C = stage === 'fix3-c' || cfix
const fix3D = stage === 'fix3-d'
const fix4A = stage === 'fix4-a'
const fix4B = stage === 'fix4-b'
const fix4C = stage === 'fix4-c'
const fix4D = stage === 'fix4-d'
const fix5 = stage === 'fix5'
const narrowChecks = stage === 'fix2' || fix3A || fix3B || bfix || fix3C || fix3D || fix4A || fix4B || fix4C || fix4D
const only = args.find(arg => arg.startsWith('--only='))?.slice(7).split(',')
const mapsOrigin = 'https://travel-map-ba5ce-tiles.web.app'
const workerOrigin = 'https://travel-map-shortlink.viatharos.workers.dev'
const region = { name: '星港測試地圖', file: '/tiles/pr7b-fixture.pmtiles', sizeBytes: bytes.length,
  builtAt: '2026-12-05T00:00:00Z', bbox: [12.75, 47.5, 13.4, 48.1] }
const manifest = [{ ...region, name: 'pr7b-fixture', label: region.name, file: 'pr7b-fixture.pmtiles' }]
const basemap = new PMTiles(new FileSource(new File([bytes], 'pr7b-fixture.pmtiles')))
const maxzoom = (await basemap.getHeader()).maxZoom
async function authEmulator(path, body, admin = false) {
  const response = await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/${path}?key=${apiKey}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(admin && { authorization: 'Bearer owner' }) }, body: JSON.stringify(body),
  })
  assert.ok(response.ok, `Auth Emulator ${path} returned ${response.status}: ${response.ok ? '' : await response.text()}`)
  return response.json()
}
const anonymous = () => authEmulator('accounts:signUp', { returnSecureToken: true })
async function googleFixture() {
  const [localId] = JSON.parse((await readFile('firestore.rules', 'utf8')).match(/function tripCreators\(\)\s*\{\s*return (\[[^\]]+\])/)[1])
  const email = 'guide-owner@example.invalid', displayName = '虛構擁有者', rawId = 'pr7b-test-google'
  await authEmulator(`projects/${projectId}/accounts:batchCreate`, { users: [{ localId, email, displayName, emailVerified: true,
    providerUserInfo: [{ providerId: 'google.com', email, displayName, rawId }] }] }, true)
  return authEmulator('accounts:signInWithIdp', { requestUri: origin, returnSecureToken: true,
    postBody: new URLSearchParams({ providerId: 'google.com', id_token: JSON.stringify({ sub: rawId, email, email_verified: true, name: displayName }) }).toString() })
}
const useGoogleFixture = ['e', 'g'].includes(stage) || narrowChecks || fix5
const auth = useGoogleFixture ? await googleFixture() : await anonymous()
const guest = useGoogleFixture ? await anonymous() : undefined
const uid = auth.localId
assert.ok(uid, 'Auth Emulator sign-up failed')
const env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8080 } })
const inviteCodes = { active: 'A'.repeat(22), archived: 'B'.repeat(22), newcomer: 'C'.repeat(22) }

async function seed() {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore()
    const batch = writeBatch(db)
    const stamp = Timestamp.now()
    if (fix3D || fix4A) {
      for (const [code, age] of [['VALIDFIXTURE', 1], ['EXPIREDFIXTURE', 8]]) {
        const created = stamp.toMillis() - age * 86400000
        batch.set(doc(db, 'trips', tripId, 'invites', code), { createdAt: Timestamp.fromMillis(created),
          expiresAt: Timestamp.fromMillis(created + 7 * 86400000), createdBy: uid })
      }
    }
    if (fix5) {
      for (const [id, code] of [[tripId, inviteCodes.active], [archiveId, inviteCodes.archived], [tripId, inviteCodes.newcomer]]) {
        batch.set(doc(db, `trips/${id}/invites/${code}`), { createdAt: stamp,
          expiresAt: Timestamp.fromMillis(stamp.toMillis() + 7 * 86400000), createdBy: uid })
      }
    }
    const trip = { name: '星港散步', startDate: '2027-04-30', endDate: '2027-05-03', timezone: 'Europe/Vienna', ownerUid: uid,
      memberUids: [uid, ...(guest ? [guest.localId] : [])], memberNames: { [uid]: '虛構旅人', ...(guest && { [guest.localId]: '旅伴示意' }) },
      memberAuth: { [uid]: auth.email ? 'google' : 'code', ...(guest && { [guest.localId]: 'code' }) },
      memberLastSeen: { [uid]: stamp, ...(guest && { [guest.localId]: stamp }) },
      ...(fix4D && { memberAvatars: { [uid]: 'p03-c2', [guest.localId]: 'p07' } }),
      countries: fix3A ? ['AT', 'DE', 'CZ', 'HU', 'SK', 'SI'] : fix3C || fix4C ? ['AT', 'DE', 'FR'] : stage === 'e' || fix3D ? ['AT', 'DE'] : [],
      lastJoinCode: null, offlineRegions: [region], status: 'active', archivedAt: null, photosPurged: false, createdAt: stamp, updatedAt: stamp }
    if (stage === 'e') {
      const today = new Intl.DateTimeFormat('sv-SE').format(new Date())
      batch.set(doc(db, `trips/${tripId}-current`), { ...trip, name: '月港週末', startDate: today, endDate: today, offlineRegions: [], countries: [] })
    }
    if (stage === 'g' || narrowChecks) {
      batch.set(doc(db, `trips/${emptyId}`), { ...trip, name: '雲港新旅程', startDate: null, endDate: null, countries: [] })
      batch.set(doc(db, `trips/${tripId}/days/empty`), { title: '空白的一天', date: null, color: '#416255', order: 3 })
    }
    const places = [
      ['a', '流光書屋', 47.8, 13.035, 'first', '09:30'], ['b', '雲岬展館', 47.8, 13.055, 'first', '10:45'],
      ['marker', '小星咖啡', 47.8, 13.045, 'first', '12:15'], ['garden', '月影花園', 47.7948, 13.0432, 'first', '13:30'],
      ['glass', '風鈴小徑', 47.7965, 13.0508, 'first', '14:10'], ['bridge', '晴雨橋廊', 47.798, 13.0418, 'first', '14:40'],
      ['clock', '分針工坊', 47.802, 13.0458, 'first', '15:15'], ['post', '晚霞郵局', 47.7972, 13.0367, 'first', '16:00'],
      ['theatre', '半月劇場', 47.8041, 13.0471, 'first', '17:30'], ['bookshop', '雪境書店', 47.803, 13.038, 'second', '11:00'],
      ['market', '松風市集', 47.805, 13.054, 'floating', null], ['candidate', '白鷺觀景台', 47.7935, 13.0375, null, null],
      ['stay', '浮光旅宿', 47.8038, 13.043, null, null],
    ]
    const points = places.slice(0, 2).map(([, , lat, lng]) => ({ lat, lng }))
    const segment = { mode: 'bus', line: '7', headsign: '雲岬展館', fromName: '流光', toName: '雲岬', platform: null,
      stops: 3, durationMin: 12, distanceM: 1800, polyline: encodePolyline(points) }
    const updated = { updatedAt: stamp, updatedBy: uid }
    for (const id of [tripId, archiveId, ...(fix4C ? [emptyId] : [])]) {
      const path = `trips/${id}`
      if (id !== emptyId) batch.set(doc(db, path), id === tripId ? trip : { ...trip, name: '星港舊旅程', status: 'archived', archivedAt: stamp })
      batch.set(doc(db, `${path}/days/first`), { title: '河岸', date: trip.startDate, color: '#186a96', order: 0 })
      batch.set(doc(db, `${path}/days/second`), { title: '山城', date: '2027-05-01', color: '#916500', order: 1 })
      batch.set(doc(db, `${path}/days/floating`), { title: '散步備案', date: fix4B ? '2027-05-02' : null, color: '#6f469c', order: 2 })
      places.forEach(([placeId, name, lat, lng, dayId, plannedTime], order) => {
        const stay = placeId === 'stay'
        batch.set(doc(db, `${path}/places/${placeId}`), { name, lat, lng, dayId, order, plannedTime, category: stay ? 'lodging' : 'sight',
          stayMinutes: fix3A && placeId === 'a' ? 90 : null, hours: '', price: fix3A && placeId === 'a' ? '€15' : '',
          note: '', links: [], checkInDate: stay ? trip.startDate : null,
          checkOutDate: stay ? trip.endDate : null, ...updated })
      })
      batch.set(doc(db, `${path}/legs/a_b`), { fromPlaceId: 'a', toPlaceId: 'b', draftKind: 'straight', draftPolyline: null,
        draftDurationMin: null, draftDistanceM: fix4C ? null : 1500, draftFetchedAt: null, primaryOptionId: 'bus', ...updated })
      if (stage === 'c' || fix4C) batch.set(doc(db, `${path}/legs/a_marker`), { fromPlaceId: 'a', toPlaceId: 'marker', draftKind: 'walk',
        draftPolyline: encodePolyline([points[0], { lat: 47.8, lng: 13.045 }]), draftDurationMin: 11, draftDistanceM: 900,
        draftFetchedAt: stamp, primaryOptionId: null, ...updated })
      batch.set(doc(db, `${path}/legOptions/bus`), { legId: 'a_b', kind: 'transit', ...(!fix4C && { mode: 'bus' }), routeEdited: false, manualMode: null,
        segments: [segment], durationMin: 12, distanceM: 1800, timeSource: 'transitous', queryBasis: 'weekdayDaytime',
        queryDate: trip.startDate, departuresInWindow: 3, fetchedAt: stamp, lastDeparture: null, lastDepartureDate: null,
        fare: '', googleMapsUrl: null, note: '', createdAt: stamp, ...updated })
    }
    if (fix4B) {
      batch.set(doc(db, `trips/${longId}-wide`), { ...trip, name: '星港跨年散步', startDate: '2027-12-18', endDate: '2028-12-31' })
      batch.set(doc(db, `trips/${longId}`), { ...trip, name: '星港跨年散步', startDate: '2027-12-18', endDate: '2028-01-31' })
      for (let i = 0; i < 17; i++) {
        const date = new Date(Date.UTC(2027, 11, 18 + i)).toISOString().slice(0, 10)
        batch.set(doc(db, `trips/${longId}/days/day-${i}`), { title: `星港散步 ${i + 1}`, date,
          color: i % 2 ? '#916500' : '#186a96', order: i })
      }
    }
    if (fix3B || bfix) {
      const place = { name: '白鷺觀景台', lat: 47.7935, lng: 13.0375, category: 'sight', dayId: null, order: 0,
        plannedTime: null, stayMinutes: null, hours: '', price: '', note: '', links: [], checkInDate: null, checkOutDate: null, ...updated }
      batch.set(doc(db, `trips/${noDaysId}`), { ...trip, name: '紙帆小旅行' })
      batch.set(doc(db, `trips/${noDaysId}/places/candidate`), place)
      batch.set(doc(db, `trips/${noCandidatesId}`), { ...trip, name: '霧港一日' })
      batch.set(doc(db, `trips/${noCandidatesId}/days/first`), { title: '晨霧散步', date: trip.startDate, color: '#186a96', order: 0 })
      batch.set(doc(db, `trips/${noCandidatesId}/places/assigned`), { ...place, dayId: 'first' })
      batch.set(doc(db, `trips/${longId}`), { ...trip, name: '星港與霧丘之間的漫長假期步行筆記與旅行草案' })
      const extraDays = [
        ['first', '從日出開始沿著星港河岸走到暮色露臺的一天', trip.startDate],
        ['second', '山城散步', '2027-05-01'],
        ['duplicate-a', '紙帆碼頭', '2027-05-05'],
        ['duplicate-b', '暮色露臺', '2027-05-05'],
        ...Array.from({ length: 20 }, (_, index) => [`draft-${index}`, `星港散步備案 ${index + 1}`, null]),
      ]
      extraDays.forEach(([id, title, date], order) => batch.set(doc(db, `trips/${longId}/days/${id}`),
        { title, date, order, color: order % 2 ? '#916500' : '#186a96' }))
      batch.set(doc(db, `trips/${tripId}/places/candidate-lodging`), {
        ...place, name: '紙帆旅宿', lat: 47.8031, lng: 13.0536, category: 'lodging', order: places.length,
      })
      batch.set(doc(db, `trips/${emptyId}-archived`), { ...trip, name: '霧港舊旅程', status: 'archived', archivedAt: stamp })
    }
    await batch.commit()
  })
}

async function signIn(page, identity = auth, root = origin) {
  await page.route(`${root}/pr7b-fixture`, route => route.fulfill({ contentType: 'text/html', body: '<title>Fixture</title>' }))
  await page.goto(`${root}/pr7b-fixture`)
  await page.evaluate(({ apiKey, auth }) => new Promise((resolve, reject) => {
    const open = indexedDB.open('firebaseLocalStorageDb', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('firebaseLocalStorage', { keyPath: 'fbase_key' })
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const transaction = db.transaction('firebaseLocalStorage', 'readwrite')
      transaction.oncomplete = () => { db.close(); resolve() }
      transaction.onerror = () => reject(transaction.error)
      transaction.objectStore('firebaseLocalStorage').put({
        fbase_key: `firebase:authUser:${apiKey}:[DEFAULT]`,
        value: { uid: auth.localId, isAnonymous: !auth.email, emailVerified: !!auth.email, email: auth.email, displayName: auth.displayName,
          providerData: auth.email ? [{ uid: 'pr7b-test-google', providerId: 'google.com', email: auth.email, displayName: auth.displayName }] : [],
          stsTokenManager: { refreshToken: auth.refreshToken, accessToken: auth.idToken, expirationTime: Date.now() + Number(auth.expiresIn) * 1000 } },
      })
    }
  }), { apiKey, auth: identity })
}

async function swipe(cdp, x, y, endY) {
  const dispatch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  await dispatch('touchStart', [{ x, y }])
  for (let step = 1; step <= 12; step++) await dispatch('touchMove', [{ x, y: y + (endY - y) * step / 12 }])
  await dispatch('touchEnd', [])
}

async function seedPhotos(page) {
  const photos = await page.evaluate(() => ['#efe0bd', '#d1e2e7'].map((sky, index) => {
    const canvas = document.createElement('canvas')
    canvas.width = 640; canvas.height = 480
    const context = canvas.getContext('2d')
    context.fillStyle = sky; context.fillRect(0, 0, 640, 480)
    context.fillStyle = '#6b675e'; context.beginPath()
    context.moveTo(0, 335); context.lineTo(150, 160); context.lineTo(250, 310); context.lineTo(400, 100 + index * 60)
    context.lineTo(640, 350); context.lineTo(640, 480); context.lineTo(0, 480); context.fill()
    return canvas.toDataURL('image/jpeg', .85).split(',')[1]
  }))
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore()
    const batch = writeBatch(db)
    for (const [order, data] of photos.entries()) batch.set(doc(db, `trips/${tripId}/places/a/photos/${order}`), {
      data: Bytes.fromBase64String(data), width: 640, height: 480, caption: '虛構照片示意', order,
      createdAt: Timestamp.now(), updatedAt: Timestamp.now(), createdBy: uid,
    })
    await batch.commit()
  })
}

async function verifyPlaces(page, context, screenshot, iphone) {
  let reverseCalls = 0
  const jsonHeaders = { 'access-control-allow-origin': '*' }
  const point = { lat: '47.8002', lon: '13.0462', name: 'Sternenhalle', display_name: '星港測試街 12', category: 'tourism', type: 'museum' }
  await context.route('**/nominatim/search?**', route => route.fulfill({ headers: jsonHeaders, json: [point] }))
  await context.route('**/nominatim/reverse?**', route => {
    reverseCalls++
    return route.fulfill({ headers: jsonHeaders, json: point })
  })
  await context.route('https://photon.komoot.io/api/**', route => route.fulfill({ headers: jsonHeaders,
    json: { features: [{ geometry: { coordinates: [+point.lon, +point.lat] }, properties: { name: point.name, 'name:zh-Hant': '星光展館' } }] } }))
  await seedPhotos(page)
  const openPlace = () => page.locator('.place-row').filter({ hasText: '流光書屋' }).click()
  const fillPanel = async () => {
    if (iphone && await page.locator('.trip-workspace').getAttribute('data-panel-height') === 'half') await page.locator('.panel-grip').click()
  }
  const choose = name => page.getByRole('button', { name, exact: true })
  await openPlace()
  await fillPanel()
  await page.locator('.photo-strip img').first().waitFor()
  await screenshot('place-view')
  await page.getByRole('button', { name: /開啟照片 1/ }).click()
  const viewer = page.getByRole('dialog', { name: '照片全螢幕檢視' })
  await viewer.locator('img').waitFor()
  await screenshot('photo-view')
  if (!iphone) { await viewer.press('ArrowRight'); await viewer.getByText('第 2 張 / 共 2 張').waitFor() }
  await choose('關閉照片').click()
  await page.locator('.transport-open').filter({ hasText: '雲岬展館' }).click()
  await fillPanel()
  await screenshot('connection-plan-view')
  await choose('現在出發').click()
  await page.locator('.route-results li').first().waitFor()
  assert.equal(await page.locator('.route-results button').filter({ hasText: '儲存' }).count(), 0)
  await fillPanel()
  await screenshot('now-view')
  await choose('返回連線').click()
  await choose('返回地點詳情').click()
  await page.locator('.transport-open').filter({ hasText: '小星咖啡' }).click()
  await fillPanel()
  await screenshot('connection-draft-view')
  await choose('返回地點詳情').click()
  await choose('編輯行程內容').click()
  await fillPanel()
  await screenshot('place-edit')
  await page.getByRole('button', { name: /開啟照片 1/ }).click()
  await viewer.locator('textarea').waitFor()
  await screenshot('photo-edit')
  await choose('關閉照片').click()
  await page.locator('.transport-open').filter({ hasText: '小星咖啡' }).click()
  await fillPanel()
  await screenshot('connection-draft-edit')
  await choose('返回地點詳情').click()
  await page.locator('.transport-open').filter({ hasText: '雲岬展館' }).click()
  await fillPanel()
  await screenshot('connection-plan-edit')
  await choose('查詢大眾運輸').click()
  await page.locator('.route-results').getByRole('button', { name: '儲存' }).waitFor()
  await fillPanel()
  await screenshot('transit-results')
  await choose('返回連線').click()
  await choose('手動描線').click()
  const sketchTop = page.locator('.sketch-top')
  await sketchTop.waitFor()
  if (!iphone) {
    assert.equal((await sketchTop.boundingBox()).width, 340)
    const layout = await sketchTop.evaluate(bar => {
      const cancel = bar.querySelector('button')
      const title = bar.querySelector('h2')
      const original = title.textContent
      title.textContent = original.repeat(10)
      try {
        const range = document.createRange()
        range.selectNodeContents(cancel)
        const style = getComputedStyle(title)
        return {
          cancelLines: new Set([...range.getClientRects()].map(rect => rect.top)).size,
          cancelFits: cancel.scrollWidth <= cancel.clientWidth,
          titleTruncates: title.scrollWidth > title.clientWidth && style.textOverflow === 'ellipsis' && style.overflowX === 'hidden',
        }
      } finally {
        title.textContent = original
      }
    })
    assert.deepEqual(layout, { cancelLines: 1, cancelFits: true, titleTruncates: true })
  }
  await screenshot('sketch')
  await page.locator('.route-sketch').getByRole('button', { name: '完成', exact: true }).click()
  await page.getByRole('dialog', { name: '新增手動方案' }).waitFor()
  await screenshot('sketch-option')
  await choose('返回描線').click()
  await sketchTop.getByRole('button', { name: '取消' }).click()
  await choose('返回地點詳情').click()
  await page.getByLabel('地點選單').click()
  await choose('重新定位').click()
  await page.locator('.map-crosshair').waitFor({ state: 'attached' })
  const map = await page.locator('.trip-map').boundingBox()
  await page.mouse.move(map.x + map.width / 2, map.y + map.height / 2)
  await page.mouse.down()
  await page.mouse.move(map.x + map.width / 2 + 40, map.y + map.height / 2 + 15, { steps: 6 })
  await page.mouse.up()
  await screenshot('relocate-adjust')
  await page.locator('.place-search').getByRole('button', { name: '完成', exact: true }).click()
  const savedLocation = page.getByText('已更新位置', { exact: true })
  await savedLocation.waitFor()
  assert.equal(reverseCalls, 0, 'Direct relocation must save without reverse geocoding')
  await page.getByRole('button', { name: /編輯資訊/ }).click()
  await page.getByLabel('名稱', { exact: true }).waitFor()
  assert.equal(await savedLocation.count(), 0, 'Relocation status must clear when opening the place form')
  await screenshot('place-form')
  await choose('住宿').click()
  assert.equal(await page.getByLabel('抵達時間').count(), 0)
  await screenshot('lodging-form')
  await choose('取消').click()
  await choose('放棄').click()
  assert.equal(await savedLocation.count(), 0, 'Returning to the detail panel must not restore the status')
  await choose('返回地點清單').click()
  await choose('新增地點').click()
  const search = page.getByRole('searchbox')
  await search.waitFor()
  assert.ok(await search.evaluate(input => input === document.activeElement))
  await screenshot('search-empty')
  await search.fill('Stern')
  await page.getByText('星光展館', { exact: true }).waitFor()
  await screenshot('search-suggestions')
  await choose('沒看到？看完整搜尋結果').click()
  await page.locator('.search-results').getByText(point.display_name).waitFor()
  await screenshot('search-results')
  await page.locator('.search-results button').first().click()
  await choose('確認位置').waitFor()
  await screenshot('location-confirm')
  await choose('微調位置').click()
  await page.locator('.map-crosshair').waitFor({ state: 'attached' })
  await page.locator('.place-search').getByRole('button', { name: '完成', exact: true }).click()
  await page.getByText(point.display_name, { exact: true }).waitFor()
  assert.equal(reverseCalls, 1, 'Adding a place still reverse geocodes after adjustment')
  await choose('確認位置').click()
  await page.getByLabel('名稱', { exact: true }).waitFor()
  await screenshot('place-add-form')
}

async function verifySettings(page, context, screenshot, iphone) {
  const button = name => page.getByRole('button', { name, exact: true })
  const settings = () => page.goto(`${origin}/trips/${tripId}/settings`)
  await page.goto(origin)
  await page.getByRole('heading', { name: 'GuideMap', exact: true }).waitFor()
  await screenshot('login')
  await signIn(page)
  await page.goto(origin)
  await page.getByRole('link', { name: /星港散步/ }).waitFor()
  await page.getByText('已封存（1）').click()
  await screenshot('trip-list')
  await button('新增行程').click()
  await screenshot('trip-create')
  await button('＋ 新增國家').click()
  const countries = page.getByRole('dialog', { name: '選擇國家' })
  await countries.getByLabel('搜尋國家').fill('austria')
  await countries.getByRole('button', { name: /奧地利/ }).click()
  await countries.getByLabel('搜尋國家').fill('DE')
  await countries.getByRole('button', { name: '德國 DE', exact: true }).click()
  await screenshot('country-picker')
  await button('返回行程表單').click()
  await button('取消').click()
  await button('放棄').click()
  await page.locator('.list-topbar summary').click()
  const backup = { format: 'travel-map-trip', version: 1, exportedAt: '2026-12-06T00:00:00Z',
    trip: { name: '虛構備份', startDate: null, endDate: null, timezone: 'Asia/Taipei', offlineRegions: [], countries: ['AT'] },
    days: [], places: [], legs: [], legOptions: [] }
  await page.locator('input[accept=".json,application/json"]').setInputFiles({ name: 'fictional.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  const confirmation = page.getByRole('dialog', { name: '匯入行程' })
  const name = confirmation.getByLabel('匯入後的行程名稱')
  assert.equal(await name.inputValue(), '虛構備份（匯入）')
  await name.fill('')
  assert.ok(await confirmation.getByRole('button', { name: '匯入', exact: true }).isDisabled())
  const importedName = iphone ? '星港匯入驗證' : '月港匯入驗證'
  await name.fill(importedName)
  await screenshot('trip-import')
  assert.equal(await page.getByRole('link', { name: new RegExp(importedName) }).count(), 0)
  await confirmation.getByRole('button', { name: '匯入', exact: true }).click()
  await page.getByText('行程已匯入。').waitFor()
  await page.getByRole('link', { name: '帳號設定' }).click()
  await page.getByText('guide-owner@example.invalid · Google').waitFor()
  await button('大').click()
  assert.equal(await page.locator('.font-preview strong').evaluate(element => getComputedStyle(element).fontSize), '22px')
  await Promise.all([/^這台裝置上的資料/, /^雲端用量$/].map(name => page.getByRole('heading', { name }).waitFor()))
  await page.getByText('正在確認未同步的變更…', { exact: true }).waitFor({ state: 'hidden' })
  await screenshot('account')
  await button('標準').click()
  await settings()
  await button('邀請旅伴').waitFor()
  await screenshot('trip-settings-owner')
  await button('編輯').click()
  await screenshot('trip-edit')
  await button('取消').click()
  await context.setOffline(true)
  await page.getByText('需要網路').first().waitFor()
  await screenshot('trip-settings-offline')
  await context.setOffline(false)

  const prepare = page.getByRole('button', { name: /^準備離線/ })
  const download = page.getByRole('button', { name: /^下載地圖/ })
  await prepare.click()
  await download.waitFor()
  await screenshot('prepare-maps-needed')
  await download.click()
  await page.getByText('可以離線使用了').waitFor()
  await screenshot('prepare-ready')
  await button('完成').click()
  await page.goto(origin + '/settings')
  await button('離線地圖').click()
  await page.locator('summary[aria-label="星港測試地圖裝置操作"]').click()
  await button('刪除').click()
  const phoneDelete = page.getByRole('dialog', { name: '刪除這台裝置上的地圖？' })
  await phoneDelete.getByRole('button', { name: '刪除', exact: true }).click()
  await page.getByText('這台裝置還沒有下載地圖。').waitFor()
  await screenshot('offline-maps')
  await settings()
  const blocked = route => route.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' },
    json: { error: { code: 403, status: 'PERMISSION_DENIED', message: 'Fixture denial' } } })
  const aggregation = /:runAggregationQuery(?:\?|$)/i
  await context.route(aggregation, blocked, { times: 1 })
  await prepare.click()
  await button('重試').waitFor()
  assert.ok((await download.getAttribute('class')).includes('ui-primary'))
  await screenshot('prepare-photos-failed')
  await context.unroute(aggregation, blocked)
  await page.goto(`${origin}/trips/${archiveId}/settings`)
  await button('取消封存').waitFor()
  await button('刪除行程').waitFor()
  await button('釋放照片空間').waitFor()
  await screenshot('trip-settings-archived')
  await signIn(page, guest)
  await settings()
  await button('編輯').waitFor()
  assert.equal(await button('邀請旅伴').count() + await button('刪除行程').count(), 0)
  await screenshot('trip-settings-companion')
  await page.goto(`${origin}/settings`)
  await button('改用 Google 帳號保存身分').waitFor()
  await screenshot('account-invite')
}

async function verifyRotation(page, screenshot) {
  const map = page.locator('.trip-map')
  const panel = page.locator('.trip-panel')
  const open = name => page.getByRole('button', { name, exact: true }).click()
  await page.locator('.place-row').filter({ hasText: '流光書屋' }).click()
  await page.getByRole('heading', { name: '流光書屋', exact: true }).waitFor()
  await page.setViewportSize({ width: 820, height: 1180 })
  await page.waitForTimeout(600)
  assert.equal((await map.boundingBox()).x, 0)
  assert.equal(await panel.getAttribute('data-layer'), 'place')
  await screenshot('ipad-portrait')
  await page.setViewportSize({ width: 1180, height: 820 })
  await page.waitForTimeout(600)
  assert.equal((await map.boundingBox()).x, 340)
  assert.equal((await panel.boundingBox()).width, 340)
  assert.equal(await panel.getAttribute('data-layer'), 'place')
  await screenshot('ipad-landscape')
  await page.setViewportSize({ width: 1440, height: 900 })
  await open('返回地點清單')
  await open('編輯行程內容')
  await open('新增地點')
  const search = page.getByRole('searchbox')
  await search.waitFor()
  assert.equal((await panel.boundingBox()).width, 340)
  await screenshot('search-sidebar')
  await search.fill('https://www.google.com/maps/@47.8002,13.0462,17z')
  await search.press('Enter')
  await page.getByRole('button', { name: '確認位置', exact: true }).waitFor()
  assert.equal((await map.boundingBox()).height, 900)
  await page.waitForTimeout(450)
  await screenshot('confirm-sidebar')
  await open('微調位置')
  await page.locator('.adjust-sidebar-help').waitFor()
  assert.equal((await map.boundingBox()).width, 1100)
  await screenshot('adjust-sidebar')
}

async function verifyOnboarding(page, context, screenshot, iphone) {
  const open = name => page.getByRole('button', { name, exact: true }).click()
  const tripUrl = `${origin}/trips/${tripId}`
  const waitForMap = async () => {
    await page.locator('.map[aria-busy=false]').waitFor()
    await page.waitForTimeout(450)
  }
  await signIn(page, await anonymous())
  await page.goto(origin)
  const invite = page.locator('.empty-trip-list').getByRole('button', { name: '我有邀請碼' })
  await page.getByText('請擁有者傳邀請連結給你', { exact: true }).waitFor()
  assert.equal(await invite.evaluate(button => button.classList.contains('ui-secondary')), true)
  assert.equal(await page.getByRole('button', { name: '新增行程' }).count(), 0)
  await screenshot('empty-companion')
  await invite.click()
  await page.getByLabel('邀請連結或邀請碼').waitFor()

  await signIn(page, guest)
  await page.goto(tripUrl)
  await waitForMap()
  const tip = page.locator('.trip-tip')
  const tipBody = tip.locator('p')
  const currentTip = async (message, screenshotName) => {
    await tipBody.filter({ hasText: message }).waitFor()
    assert.equal(await tipBody.evaluate(text => {
      const range = document.createRange()
      range.selectNodeContents(text)
      return new Set([...range.getClientRects()].map(rect => rect.top)).size <= 3
    }), true)
    await screenshot(screenshotName)
    await open('知道了')
    await tip.waitFor({ state: 'hidden' })
  }

  await currentTip('這是共享行程', 'tip-companion')
  await open('編輯行程內容')
  await currentTip('點右上角的打勾回到檢視', 'tip-edit')
  await open('完成')
  await page.locator('.day-middle-label').click()
  await page.locator('.day-middle-label').click()
  await page.getByRole('dialog', { name: '每一天' }).getByRole('button', { name: /空白的一天/ }).click()
  await page.getByText('這天還沒有地點', { exact: true }).waitFor()
  await waitForMap()
  await screenshot('empty-day')
  await open('全部')
  await page.getByRole('button', { name: /流光書屋/ }).first().click()
  await page.locator('.transport-open').filter({ hasText: '雲岬展館' }).click()
  assert.equal(await page.locator('.route-panel > .ui-top-bar + .trip-tip ~ .route-options').count(), 1,
    'Connection tip must appear between the header and the options')
  await currentTip('點方案可看乘車細節', 'tip-connection')
  assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('travel-map:tips-seen'))),
    ['companion', 'edit', 'connection'])

  await page.reload()
  await open('編輯行程內容')
  assert.equal(await tip.count(), 0)
  await open('完成')
  await page.getByRole('button', { name: /流光書屋/ }).first().click()
  await page.locator('.transport-open').filter({ hasText: '雲岬展館' }).click()
  await page.locator('.route-panel').waitFor()
  assert.equal(await tip.count(), 0)

  await page.goto(`${origin}/trips/${emptyId}`)
  const addPlace = page.getByRole('button', { name: /新增地點/ })
  await page.getByText('這個行程還沒有地點', { exact: true }).waitFor()
  assert.equal(await page.locator('.trip-empty-guide button').count(), 1)
  assert.equal(await page.getByRole('button', { name: '編輯行程內容', exact: true }).count(), 1)
  await waitForMap()
  await screenshot('empty-trip')
  await context.setOffline(true)
  await addPlace.getByText('需要網路').waitFor()
  assert.equal(await addPlace.getAttribute('aria-disabled'), 'true')
  await screenshot('empty-trip-offline')
  await context.setOffline(false)
  await addPlace.getByText('需要網路').waitFor({ state: 'hidden' })
  await page.evaluate(() => localStorage.setItem('travel-map:font-size', 'large'))
  await page.reload()
  await addPlace.click()
  const searchInput = page.locator('.place-search input').first()
  await searchInput.waitFor()
  assert.equal(await page.locator('html').getAttribute('data-font-size'), 'large')
  assert.equal(await searchInput.evaluate(input => getComputedStyle(input).fontSize), '16px')
  await screenshot('large-search')
  assert.equal(await page.evaluate(() => localStorage.getItem('travel-map:edit-mode')), 'true')

  if (iphone) {
    await page.goto(`${tripUrl}?browser=1`)
    const install = page.locator('.install-hint')
    await install.getByText(/請將 GuideMap 加入主畫面/).waitFor()
    await waitForMap()
    const header = await page.locator('.trip-header').boundingBox()
    const banner = await install.boundingBox()
    assert.ok(header.y >= banner.y + banner.height)
    await screenshot('install-hint')
  }
}

async function verify(browser, serverOrigin, device, emptyOwner = false, stageAOnly = false) {
  const fix2Width = narrowChecks ? Number(device) : undefined
  const landscape = device === 'ipad-landscape'
  const ipad = device === 'ipad' || landscape
  const iphone = device === 'iphone' || !!fix2Width
  const context = await browser.newContext({
    viewport: landscape ? { width: 1194, height: 834 } : ipad ? { width: 820, height: 1180 } : iphone ? { width: fix2Width ?? 390, height: 844 } :
      fix3B || fix3C || fix4A || fix4B || fix4C || fix4D || fix5 ? { width: 1280, height: 800 } : { width: 1440, height: 900 },
    deviceScaleFactor: ipad ? 2 : iphone ? 3 : 1, isMobile: iphone || ipad, hasTouch: iphone || ipad,
    reducedMotion: 'reduce', serviceWorkers: bfix || fix4D ? 'allow' : 'block',
    userAgent: ipad ? 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' :
      iphone && (stage === 'g' || narrowChecks || fix5)
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
      : undefined,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const screenshot = async (name, suffix = '') => {
    if (cfix && (device !== '390' || name !== 'url-no-match')) return
    const filename = `${stage}-${cfix ? 'url' : name}-${device}${suffix}.png`
    if (fix3C && !(device === '390' || device === '320' && name === 'results' || device === 'desktop' && name === 'third')) return
    if (stage === 'fix2' && (fix2Width === 375 || fix2Width === 320 && !['trip-create', 'day-create', 'place-form', 'lodging-form'].includes(name))) return
    if (fix3A && !(fix2Width === 390 && ['trip-list', 'trip-create', 'place-form', 'lodging-form', 'discard', 'status-bar',
      'diagnostics-off', 'diagnostics-on', 'place-detail'].includes(name) || fix2Width === 320 &&
      ['trip-list-large', 'trip-create', 'place-form', 'lodging-form'].includes(name))) return
    if (fix3B && !(device === '390' || device === '320' && name === 'large-header-and-days' ||
      device === 'desktop' && name === 'overview-edit')) return
    if (!only || only.includes(filename)) await page.screenshot({ path: output + filename })
  }
  let transitCalls = 0
  try {
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin === origin || url.origin === serverOrigin ||
          url.hostname === '127.0.0.1' && ['8080', '9099'].includes(url.port)) return route.continue()
      return route.abort()
    })
    if (iphone || ipad) await context.addInitScript(landscape => {
      Object.defineProperty(navigator, 'standalone', { value: new URL(location.href).searchParams.get('browser') !== '1' })
      document.addEventListener('DOMContentLoaded', () => {
        const top = landscape ? '24px' : '47px'
        document.documentElement.style.setProperty('--safe-top', top)
        document.documentElement.style.setProperty('--screen-safe-top', top)
        document.documentElement.style.setProperty('--safe-bottom', landscape ? '20px' : '34px')
      })
    }, landscape)
    await context.route('https://tiles.openfreemap.org/**', async route => {
      const path = new URL(route.request().url()).pathname
      const headers = { 'access-control-allow-origin': '*' }
      if (path === '/planet') return route.fulfill({ headers, json: {
        tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/fixture/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom,
      } })
      const [, z, x, y] = /\/fixture\/(\d+)\/(\d+)\/(\d+)\.pbf/.exec(path)
      const tile = await basemap.getZxy(+z, +x, +y)
      await route.fulfill({ headers, contentType: 'application/vnd.mapbox-vector-tile', body: tile ? Buffer.from(tile.data) : Buffer.alloc(0) })
    })
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization' }
    await context.route(mapsOrigin + '/manifest.json', route => route.fulfill({ headers, json: manifest }))
    await context.route(mapsOrigin + '/pr7b-fixture.pmtiles*', route => route.fulfill({ headers, body: bytes }))
    await context.route(workerOrigin + '/maps/job', route => route.request().method() === 'OPTIONS'
      ? route.fulfill({ headers, status: 204 }) : route.fulfill({ headers, json: { job: null, state: null } }))
    await context.route('https://api.transitous.org/**', route => {
      transitCalls++
      const time = Date.parse(new URL(route.request().url()).searchParams.get('time'))
      const departure = new Date(time + 5 * 60_000).toISOString()
      const arrival = new Date(time + 17 * 60_000).toISOString()
      const points = [{ lng: 13.035, lat: 47.8 }, { lng: 13.055, lat: 47.8 }]
      return route.fulfill({ json: { direct: [], itineraries: [{ startTime: departure, endTime: arrival, duration: 720, transfers: 0,
        legs: [{ mode: 'BUS', duration: 720, displayName: '7', startTime: departure, endTime: arrival,
          from: { name: '流光' }, to: { name: '雲岬' }, legGeometry: { points: encodePolyline(points), precision: 6 } }],
      }] } })
    })
    if (fix5) {
      const invite = { page, context, origin, tripId, archiveId, inviteCodes, env, signIn, guest, anonymous, screenshot }
      const baseline = serverOrigin !== origin
      if (!baseline && !landscape) await verifyFix5Invite({ ...invite, iphone })
      await signIn(page, auth, serverOrigin)
      let measurements
      if (iphone) await verifyFix5Mobile({ page, origin, tripId, screenshot })
      else measurements = await verifyFix5Wide({ page, context, origin: serverOrigin, tripId, landscape, screenshot })
      assert.deepEqual(errors, [])
      return measurements
    }
    if (fix4D) {
      await verifyFix4D({ page, origin, tripId, screenshot, env, signIn, guest, uid })
      assert.deepEqual(errors, [])
      return
    }
    if (fix4C) {
      await signIn(page)
      await verifyFix4C({ page, context, origin, tripId, emptyId, screenshot, env })
      assert.deepEqual(errors, [])
      return
    }
    if (fix4B) {
      await signIn(page)
      await verifyFix4B({ page, context, origin, tripId, screenshot, swipe, env, longId })
      assert.deepEqual(errors, [])
      return
    }
    if (fix4A) {
      await signIn(page)
      await verifyFix4A({ page, context, origin, tripId, archiveId, screenshot, seedPhotos })
      assert.deepEqual(errors, [])
      return
    }
    if (fix3D) {
      const backup = page.getByRole('button', { name: /^登入完又回到這裡？\s*換一種方式登入$/ })
      if (device === '320') {
        await page.addInitScript(() => localStorage.setItem('travel-map:font-size', 'large'))
        await page.goto(origin)
        await backup.waitFor()
        const sameLine = () => backup.locator('span').evaluateAll(elements => elements[0].offsetTop === elements[1].offsetTop)
        assert.ok(await sameLine())
        await screenshot('login-large')
        await signIn(page, guest)
        await page.goto(origin + '/settings')
        await backup.waitFor()
        await page.getByText('小字說明', { exact: true }).waitFor()
        assert.ok(await sameLine())
        await page.getByRole('button', { name: '離線地圖', exact: true }).waitFor()
        await checkLayout(page, 'account-large')
        await screenshot('account-large')
        assert.deepEqual(errors, [])
        return
      }
      for (const [role, identity] of [['owner', auth], ['guest', guest]]) {
        await signIn(page, identity)
        await page.goto(origin)
        await page.locator('.ticket-list a').first().waitFor()
        const menu = page.locator('.list-topbar summary')
        assert.equal(await page.getByRole('button', { name: '新增行程' }).count(), role === 'owner' ? 1 : 0)
        await checkLayout(page, 'list-' + role)
        await screenshot('list-' + role)
        await screenshot(role === 'owner' ? 'list-more' : 'list-more-guest')
        await menu.click()
        const popup = page.locator('.list-topbar .ui-menu')
        await popup.waitFor()
        const rect = await popup.boundingBox()
        assert.ok(rect.y >= (await menu.boundingBox()).y)
        assert.equal(await popup.getByRole('button', { name: '匯入行程' }).count(), role === 'owner' ? 1 : 0)
        if (role === 'owner') await screenshot('list-menu')
        await page.getByRole('heading', { name: '我的行程' }).click()
        assert.equal(await popup.isVisible(), false)
        await page.goto(origin + '/trips/' + tripId + '/settings')
        await page.getByRole('heading', { name: '成員 2/3' }).waitFor()
        if (role === 'owner') {
          await page.getByText(/^邀請連結 · .*建立$/).waitFor()
          assert.equal(await page.locator('#invite-traveler li').count(), 1)
          await page.getByText(/^有效至 .*\d\d:\d\d$/).waitFor()
          await env.withSecurityRulesDisabled(async admin => {
            const expired = doc(admin.firestore(), 'trips', tripId, 'invites', 'EXPIREDFIXTURE')
            for (let attempt = 0; attempt < 50 && (await getDoc(expired)).exists(); attempt++) {
              await new Promise(resolve => setTimeout(resolve, 100))
            }
            assert.equal((await getDoc(expired)).exists(), false)
          })
        } else assert.equal(await page.getByText(/每個邀請連結只供一人使用/).count(), 0)
        await checkLayout(page, 'settings-' + role)
        await screenshot('settings-' + role)
        if (role === 'owner') {
          await page.goto(origin + '/trips/' + archiveId + '/settings')
          await page.getByText('已封存 · 唯讀', { exact: true }).waitFor()
          assert.equal(await page.getByRole('button', { name: '邀請旅伴' }).count(), 0)
          assert.equal(await page.getByText(/每個邀請連結只供一人使用/).count(), 0)
          await screenshot('settings-archived')
          await page.goto(origin + '/settings')
          await page.getByText('尚未計算', { exact: true }).waitFor()
          await page.getByRole('heading', { name: /^這台裝置上的資料/ })
            .evaluate(node => node.closest('section').scrollIntoView({ block: 'center' }))
          await screenshot('account-storage')
          const cloud = page.getByRole('heading', { name: '雲端用量', exact: true })
          await cloud.evaluate(node => node.closest('section').scrollIntoView({ block: 'center' }))
          await checkLayout(page, 'account-usage')
          await screenshot('account-usage')
          await page.getByRole('button', { name: '計算', exact: true }).click()
          const usage = page.locator('.cloud-usage summary')
          await usage.waitFor()
          assert.match(await usage.innerText(), /（0%）/)
          assert.ok(await usage.evaluate(node => node.getBoundingClientRect().right <= node.closest('.ui-group > div').getBoundingClientRect().right - 8))
          let counts = 0
          let simulatedPhotos = 1000
          await context.route('**/*:runAggregationQuery*', route => {
            const [{ alias }] = route.request().postDataJSON().structuredAggregationQuery.aggregations
            return route.fulfill({ json: [{
              result: { aggregateFields: { [alias]: { integerValue: counts++ === 0 ? String(simulatedPhotos) : '0' } } },
              readTime: new Date().toISOString(),
            }] })
          })
          const warning = page.getByText(/^雲端空間已用 80%/)
          await page.getByRole('button', { name: '重新計算', exact: true }).click()
          await usage.getByText('照片 1000 張', { exact: true }).waitFor()
          assert.match(await usage.innerText(), /（28%）/)
          await cloud.evaluate(node => node.closest('section').scrollIntoView({ block: 'center' }))
          await screenshot('account-usage-calculated')
          counts = 0
          simulatedPhotos = 2855
          await page.getByRole('button', { name: '重新計算', exact: true }).click()
          await usage.getByText('照片 2855 張', { exact: true }).waitFor()
          assert.match(await usage.innerText(), /（80%）/)
          assert.equal(await warning.count(), 0)
          counts = 0
          simulatedPhotos = 3000
          await page.getByRole('button', { name: '重新計算', exact: true }).click()
          await warning.waitFor()
          assert.match(await usage.innerText(), /（84%）/)
          await cloud.evaluate(node => node.closest('section').scrollIntoView({ block: 'center' }))
          await screenshot('account-usage-warning')
          await page.goto(origin + '/trips/' + tripId + '/settings')
          await page.getByText('比台灣慢 6 小時', { exact: true }).waitFor()
          await screenshot('timezone-card')
          await page.getByRole('button', { name: '編輯', exact: true }).click()
          await page.getByRole('button', { name: '選擇當地時區' }).click()
          const timezone = page.getByRole('dialog', { name: '當地時區' })
          await timezone.getByRole('heading', { name: '奧地利', exact: true }).waitFor()
          assert.equal(await timezone.getByRole('heading', { name: '德國', exact: true }).count(), 0)
          await timezone.getByRole('searchbox').fill('Honolulu')
          await timezone.getByRole('button', { name: /夏威夷/ }).waitFor()
          await timezone.getByRole('searchbox').fill('')
          await screenshot('timezone-picker')
          await timezone.getByRole('button', { name: '返回行程表單' }).click()
          await page.evaluate(() => { Intl.supportedValuesOf = undefined })
          await page.getByRole('button', { name: '選擇當地時區' }).click()
          await timezone.getByRole('heading', { name: '奧地利', exact: true }).waitFor()
          assert.equal(await timezone.getByRole('heading', { name: '其他時區' }).count(), 0)
          await page.goto(origin)
          await page.getByRole('button', { name: '新增行程', exact: true }).click()
          await page.getByRole('button', { name: '＋ 新增國家' }).click()
          const countries = page.getByRole('dialog', { name: '選擇國家' })
          await countries.getByRole('searchbox').fill('美國')
          await countries.getByRole('button', { name: '美國 US' }).click()
          await countries.getByRole('button', { name: '返回行程表單' }).click()
          await page.getByText('美國有不只一個時區，請選擇').waitFor()
          assert.equal(await page.getByRole('button', { name: '建立', exact: true }).isDisabled(), true)
          await screenshot('timezone-multiple')
          await page.evaluate(() => { Intl.supportedValuesOf = undefined })
          await page.getByRole('button', { name: '選擇當地時區' }).click()
          await timezone.getByRole('heading', { name: '美國', exact: true }).waitFor()
          const currentZone = timezone.getByRole('button', { pressed: true })
          assert.equal(await currentZone.count(), 0)
          assert.equal(await timezone.getByRole('heading', { name: '其他時區' }).count(), 0)
          await timezone.getByRole('searchbox').fill('Europe/London')
          assert.equal(await timezone.getByRole('button', { name: /倫敦|英國/ }).count(), 0)
          await timezone.getByRole('searchbox').fill('')
          await timezone.locator('.timezone-row').first().click()
          await page.getByRole('button', { name: '選擇當地時區' }).click()
          await currentZone.waitFor()
          assert.equal(await currentZone.count(), 1)
          await page.goto(origin + '/trips/' + tripId)
          await page.locator('.place-row').filter({ hasText: '流光書屋' }).click()
          await page.locator('.transport-open').first().click()
          await page.getByRole('button', { name: '現在出發' }).click()
          await page.locator('.route-results .route-meta').getByText(/中歐時間/).waitFor()
          await screenshot('timezone-query')
          await page.goto(origin + '/settings')
          const editProfile = page.getByRole('button', { name: '編輯個人資料' })
          await editProfile.click()
          const editor = page.getByRole('dialog', { name: '編輯個人資料' })
          const name = editor.getByRole('textbox', { name: '顯示名稱' })
          assert.equal(await name.inputValue(), '虛構旅人')
          await editor.getByRole('button', { name: '狐狸・墨鏡', exact: true }).click()
          await name.fill('星港旅伴')
          await editor.getByRole('heading', { name: '編輯個人資料' }).waitFor()
          await checkLayout(page, 'profile-edit')
          await screenshot('profile-edit')
          assert.equal(await editor.locator('.portrait-options img').count(), 12)
          await screenshot('profile-overview')
          await editor.getByRole('button', { name: '儲存', exact: true }).click()
          await editor.waitFor({ state: 'hidden' })
          await page.goto(origin + '/trips/' + tripId + '/settings')
          await page.getByText('星港旅伴（你）', { exact: true }).waitFor()
          assert.equal(await editProfile.count(), 0)
          const activeAvatar = page.locator('.member-profile-line').filter({ hasText: '星港旅伴（你）' }).locator('[data-avatar]')
          assert.equal(await activeAvatar.getAttribute('data-avatar'), 'p04')
          await screenshot('profile-members')
          await env.withSecurityRulesDisabled(async admin => {
            const get = id => getDoc(doc(admin.firestore(), 'trips', id))
            for (const id of [tripId, emptyId]) {
              const snapshot = await get(id)
              assert.equal(snapshot.get('memberNames')[uid], '星港旅伴')
              assert.equal(snapshot.get('memberAvatars')[uid], 'p04')
            }
            assert.equal((await get(archiveId)).get('memberNames')[uid], '虛構旅人')
          })
          await page.goto(origin + '/settings')
          await page.locator('.profile-line').getByText('星港旅伴', { exact: true }).waitFor()
          assert.equal(await page.locator('.profile-line [data-avatar]').getAttribute('data-avatar'), 'p04')
          await page.goto(origin)
          await page.locator('.ticket-list a').first().waitFor()
          assert.equal(await page.locator('.list-topbar [data-avatar]').getAttribute('data-avatar'), 'p04')
          await page.evaluate(() => {
            window.clipboardCalls = 0
            window.fixtureClipboard = '虛構的普通文字'
            Object.defineProperty(navigator.clipboard, 'readText', { value: async () => {
              window.clipboardCalls++
              if (window.fixtureClipboard === null) throw new DOMException('Denied', 'NotAllowedError')
              return window.fixtureClipboard
            } })
          })
          await page.locator('.list-topbar summary').click()
          await page.getByRole('button', { name: '我有邀請碼' }).click()
          const invite = page.getByRole('dialog', { name: '我有邀請碼' })
          const input = invite.getByRole('textbox', { name: '邀請連結或邀請碼' })
          await input.waitFor()
          assert.equal(await page.evaluate(() => window.clipboardCalls), 0)
          await invite.getByRole('button', { name: '貼上', exact: true }).click()
          await invite.getByText('剪貼簿裡不是邀請連結，請重新複製').waitFor()
          assert.equal(await input.inputValue(), '')
          await checkLayout(page, 'invite-invalid-clipboard')
          await screenshot('invite-invalid-clipboard')
          await page.evaluate(() => { window.fixtureClipboard = null })
          await invite.getByRole('button', { name: '貼上', exact: true }).click()
          await invite.getByText('無法讀取剪貼簿，請長按輸入框貼上').waitFor()
          await screenshot('invite-denied-clipboard')
          await input.fill('無效邀請')
          assert.equal(await invite.getByRole('alert').count(), 0)
          await invite.getByRole('button', { name: '確認邀請', exact: true }).click()
          await invite.getByText('邀請格式不正確，請貼上完整連結或含行程編號的邀請碼。').waitFor()
          await screenshot('invite-invalid-format')
          await page.evaluate(() => { window.fixtureClipboard = 'fictional-trip/ExampleFixtureCode1234' })
          await invite.getByRole('button', { name: '貼上', exact: true }).click()
          await page.waitForFunction(() => document.querySelector('.invite-paste-row input')?.value.startsWith('fictional-trip/'))
          assert.equal(await invite.getByRole('alert').count(), 0)
          assert.equal(await page.evaluate(() => window.clipboardCalls), 3)
        }
      }
      assert.deepEqual(errors, [])
      return
    }
    if (fix3C) {
      await signIn(page)
      await verifyFix3C({ page, context, origin, tripId, emptyId, screenshot })
      assert.deepEqual(errors, [])
      return
    }
    if (bfix) {
      await signIn(page)
      const go = id => page.goto(origin + '/trips/' + id)
      for (const id of [tripId, archiveId]) {
        await go(id)
        const link = page.getByRole('link', { name: /^行程設定 · / })
        await link.waitFor()
        await page.waitForFunction(() => !!navigator.serviceWorker.controller)
        await context.setOffline(true)
        await link.click()
        await page.getByRole('heading', { name: '行程設定' }).waitFor()
        await page.getByRole('button', { name: /^準備離線/ }).click()
        await page.getByRole('heading', { name: '準備離線', exact: true }).waitFor()
        assert.equal(await page.evaluate(() => navigator.onLine), false)
        await context.setOffline(false)
      }
      await go(longId)
      await page.getByRole('button', { name: '編輯行程內容' }).click()
      await page.locator('.day-middle-label').click()
      await page.locator('.day-middle-label').click()
      const row = page.locator('.day-overview-select').filter({ hasText: '山城散步' })
      const bounds = await row.boundingBox()
      const cdp = await context.newCDPSession(page)
      await screenshot('overview')
      await swipe(cdp, bounds.x + 45, bounds.y + 10, bounds.y + 25)
      assert.equal(await row.getAttribute('aria-current'), null)
      await swipe(cdp, bounds.x + 45, bounds.y + 10, bounds.y + 13)
      await page.locator('.day-overview').waitFor({ state: 'detached' })
      assert.match(await page.locator('.day-middle-label').innerText(), /山城散步/)
      await go(emptyId)
      await page.getByText('地點可以先放候選，之後再排進某一天', { exact: true }).waitFor()
      await screenshot('empty-edit')
      await page.getByRole('button', { name: '＋ 新增第一天' }).click()
      const title = page.getByRole('textbox', { name: '標題' })
      assert.ok(await title.evaluate(el => el === document.activeElement && getComputedStyle(el).outlineStyle === 'none'))
      await screenshot('new-day')
      assert.deepEqual(errors, [])
      return
    }
    if (fix3B) {
      if (emptyOwner) {
        await signIn(page)
        await page.goto(serverOrigin)
        await page.getByText('建立行程後，就能安排每天要去的地點與路線。', { exact: true }).waitFor()
        assert.equal(await page.getByRole('button', { name: '新增行程', exact: true }).count(), 1)
        await screenshot('empty-owner')
        await signIn(page, await anonymous())
        await page.goto(serverOrigin)
        await page.getByText('請擁有者傳邀請連結給你', { exact: true }).waitFor()
        await page.locator('.empty-trip-list').getByRole('button', { name: '我有邀請碼' }).waitFor()
        await screenshot('empty-companion')
      } else {
        await signIn(page)
        await verifyFix3B({ page, context, origin, screenshot, swipe, env, tripId, archiveId, emptyId, noDaysId, noCandidatesId, longId, touch: iphone || ipad })
      }
      assert.deepEqual(errors, [])
      return
    }
    if (fix2Width) {
      if (stageAOnly) {
        await signIn(page)
        await verifyFix3A({ page, context, origin, tripId, screenshot, swipe })
        assert.deepEqual(errors, [])
        return
      }
      const captureFix2 = fix3A ? name => ['trip-create', 'place-form', 'lodging-form'].includes(name) && screenshot(name) : screenshot
      await verifyFix2({ page, context, screenshot: captureFix2, origin, tripId, emptyId, width: fix2Width, seedPhotos, env,
        signIn: (invited = false) => signIn(page, invited ? guest : auth) })
      assert.deepEqual(errors, [])
      return
    }
    if (stage === 'e') {
      await verifySettings(page, context, screenshot, iphone)
      assert.deepEqual(errors, [])
      console.log(device, 'settings flows passed')
      return
    }
    if (stage === 'g') {
      if (emptyOwner) {
        await signIn(page)
        await page.goto(serverOrigin)
        await page.getByText('建立行程後，就能安排每天要去的地點與路線。', { exact: true }).waitFor()
        assert.deepEqual(await page.locator('.settings-sheet .ui-primary').allTextContents(), ['新增行程'])
        await screenshot('empty-owner')
      } else {
        await verifyOnboarding(page, context, screenshot, iphone)
        console.log(device, 'empty states, one-time tips and install hint passed')
      }
      assert.deepEqual(errors, [])
      return
    }
    await signIn(page)
    const openTrip = (id = tripId, query = '') => page.goto(`${serverOrigin}/trips/${id}${query}`)
    const ready = async () => {
      await page.locator('.trip-marker').first().waitFor()
      await page.locator('.map[aria-busy=false]').waitFor()
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(450)
    }
    const shell = page.locator('.trip-workspace')
    const panel = page.locator('.trip-panel')
    const routeToggle = page.getByRole('button', { name: '所有路線' })
    const edit = page.getByRole('button', { name: '編輯行程內容' })
    const done = page.getByRole('button', { name: '完成', exact: true })
    const choose = name => page.locator('.day-tabs').getByRole('button', { name })
    const diag = page.getByRole('button', { name: '同步診斷', exact: true })
    const heights = {}

    await openTrip()
    await ready()
    if (baselineRoot) {
      await choose(/河岸/).click()
      await page.waitForTimeout(550)
      await screenshot('labels-before')
      return
    }
    if (stage === 'c') {
      await verifyPlaces(page, context, screenshot, iphone)
      assert.deepEqual(errors, [])
      console.log(device, 'place and connection flows passed')
      return
    }
    if (stage === 'f') {
      await verifyRotation(page, screenshot)
      assert.deepEqual(errors, [])
      console.log('iPad orientation and desktop map tools passed')
      return
    }
    await edit.waitFor()
    assert.equal(await page.locator('.trip-status').count(), 0)
    const mapBox = await page.locator('.trip-map').boundingBox()
    assert.equal(mapBox.x, iphone ? 0 : 340)
    assert.equal(mapBox.height, iphone ? 844 : 900)
    heights.half = Math.round((await panel.boundingBox()).height)
    await screenshot('view-all')
    await routeToggle.click()
    assert.equal(await routeToggle.getAttribute('aria-pressed'), 'true')
    await page.waitForTimeout(360)
    await screenshot('routes-on')
    assert.equal(transitCalls, 0, 'showing saved routes should never call Transitous')
    await choose(/河岸/).click()
    assert.equal(await routeToggle.count(), 0)
    await page.waitForTimeout(200)
    await screenshot('view-day')

    if (iphone) {
      const cdp = await context.newCDPSession(page)
      const grip = page.locator('.panel-grip')
      const drag = async (finish, state, area = grip) => {
        const box = await area.boundingBox()
        await swipe(cdp, area === grip ? 195 : box.x + 18, box.y + box.height / 2, finish)
        await page.locator(`.trip-workspace[data-panel-height=${state}]`).waitFor({ timeout: 3000 })
        heights[state] = Math.round((await panel.boundingBox()).height)
      }
      await drag(824, 'collapsed')
      await screenshot('panel-collapsed')
      await drag(481, 'half', choose('全部'))
      await drag(245, 'full')
      await screenshot('panel-full')
      const scroll = page.locator('.trip-panel-scroll')
      const scrollBox = await scroll.boundingBox()
      await swipe(cdp, scrollBox.x + 170, scrollBox.y + 240, scrollBox.y + 70)
      assert.equal(await shell.getAttribute('data-panel-height'), 'full')
      assert.ok(await scroll.evaluate(element => element.scrollTop) > 0)
      await swipe(cdp, 150, 197, 139)
      assert.equal(await shell.getAttribute('data-panel-height'), 'full')
      await drag(485, 'half')
      await scroll.evaluate(element => { element.scrollTop = 0 })
    }

    await page.locator('.place-row').filter({ hasText: '流光書屋' }).click()
    assert.equal(await panel.getAttribute('data-layer'), 'place')
    assert.equal(await page.locator('.place-groups').count(), 0)
    await page.getByRole('link', { name: '在 Google Maps 開啟' }).waitFor()
    await page.locator('.transport-open').first().click()
    assert.equal(await panel.getAttribute('data-layer'), 'connection')
    await page.getByRole('button', { name: '現在出發' }).click()
    await page.getByRole('button', { name: '返回連線' }).waitFor()
    assert.equal(transitCalls, 1)
    await page.locator('.route-results .route-options > li').first().waitFor()
    assert.equal(await page.getByRole('button', { name: '儲存為方案' }).count(), 0)
    await page.getByRole('button', { name: '返回連線' }).click()
    await page.getByRole('button', { name: '返回地點詳情' }).click()
    await page.getByRole('button', { name: '返回地點清單' }).click()

    await edit.click()
    await done.waitFor()
    await choose('全部').click()
    await choose(/河岸/).click()
    await page.waitForTimeout(360)
    await screenshot('edit')
    const editDay = async name => {
      await page.locator('.day-middle-label').click()
      const overview = page.getByRole('dialog', { name: '每一天' })
      await overview.getByLabel(name + '的操作').click()
      await overview.getByRole('button', { name: '編輯', exact: true }).click()
    }
    await editDay('河岸')
    await page.getByLabel('標題', { exact: true }).waitFor()
    await page.getByRole('button', { name: '取消', exact: true }).click()
    await page.reload()
    await done.waitFor()
    await ready()

    await context.setOffline(true)
    await page.getByText('離線 · 無可用離線地圖').waitFor()
    assert.equal(await page.locator('.trip-panel-footer button').getAttribute('aria-disabled'), 'true')
    await page.locator('.trip-panel-footer').getByText('需要網路').waitFor()
    await screenshot('offline')
    await context.setOffline(false)
    await page.locator('.trip-status').waitFor({ state: 'detached' })
    await done.click()
    await page.getByRole('link', { name: /^行程設定 · / }).click()
    await page.getByRole('button', { name: /^準備離線/ }).click()
    await page.getByRole('button', { name: /^下載地圖/ }).click()
    await page.getByText(/打包 · 已下載/).waitFor()
    await page.getByRole('button', { name: '關閉準備離線' }).click()
    await page.getByRole('link', { name: '返回行程地圖' }).click()
    await ready()
    await edit.click()
    await context.setOffline(true)
    await page.getByText('離線 · 離線地圖 1/1 可用').waitFor()
    await page.waitForTimeout(450)
    await screenshot('offline-map')
    await choose(/河岸/).click()
    await editDay('河岸')
    await page.getByLabel('標題', { exact: true }).fill('河岸離線驗證')
    await page.getByRole('button', { name: '儲存', exact: true }).click()
    await page.getByText('有 1 筆未同步變更').waitFor()
    if (iphone) await screenshot('pending')
    const archiveTrip = (archived) => env.withSecurityRulesDisabled(context => updateDoc(doc(context.firestore(), 'trips', tripId), {
      status: archived ? 'archived' : 'active', archivedAt: archived ? Timestamp.now() : null,
    }))
    await archiveTrip(true)
    await context.setOffline(false)
    await page.getByText(/同步失敗.*權限被拒/).waitFor()
    if (iphone) await screenshot('sync-failure')
    await page.getByRole('button', { name: '關閉同步失敗通知' }).click()
    await archiveTrip(false)
    await page.locator('.trip-status').waitFor({ state: 'detached' })
    await done.click()
    await openTrip(tripId, '?diag=1')
    await ready()
    await diag.waitFor()
    await screenshot('diagnostics-icon')
    await diag.click()
    const dialog = page.getByRole('dialog', { name: '同步診斷' })
    await dialog.waitFor()
    await screenshot('diagnostics-open')
    await dialog.getByRole('button', { name: '關閉', exact: true }).click()
    await dialog.waitFor({ state: 'detached' })
    await page.goto(`${serverOrigin}/settings`)
    await page.getByRole('button', { name: '查看診斷內容', exact: true }).waitFor()
    assert.equal(await page.locator('.diagnostics-button').count(), 0)

    await page.evaluate(() => localStorage.setItem('travel-map:edit-mode', 'true'))
    await openTrip(archiveId, '?diag=0')
    await ready()
    await page.locator('.trip-subtitle').getByText('已封存 ·', { exact: true }).waitFor()
    assert.equal(await edit.count() + await done.count() + await diag.count(), 0)
    assert.equal(await page.evaluate(() => localStorage.getItem('travel-map:edit-mode')), 'true')
    await screenshot('archived')

    await page.evaluate(() => {
      localStorage.setItem('travel-map:font-size', 'large')
      localStorage.setItem('travel-map:edit-mode', 'false')
    })
    await openTrip()
    await ready()
    assert.equal(await page.locator('.trip-header h1').evaluate(h1 => getComputedStyle(h1).fontSize), '22px')
    await page.locator('.trip-marker-face').first().waitFor()
    assert.ok(await page.locator('.trip-marker-face').first().evaluate(marker => {
      const expected = marker.closest('[data-compact-markers]') ? 21.6 : 27
      return Math.abs(marker.getBoundingClientRect().width - expected) < .1
    }))
    await routeToggle.click()
    await page.waitForTimeout(360)
    await screenshot('large')
    if (iphone) {
      await page.evaluate(() => {
        const chrome = document.createElement('div')
        chrome.style.cssText = 'position:fixed;z-index:50;top:13px;left:30px;right:28px;display:flex;justify-content:space-between;align-items:center;color:white;font:700 15px system-ui;pointer-events:none'
        chrome.innerHTML = '<span>9:41</span><svg width="66" height="17" viewBox="0 0 66 17" aria-hidden="true"><path fill="currentColor" d="M0 11h3v4H0zm5-3h3v7H5zm5-3h3v10h-3zm5-3h3v13h-3z M23 5a12 12 0 0 1 15 0l-1.5 2a10 10 0 0 0-12 0zm3 4a7 7 0 0 1 9 0l-2 2a4 4 0 0 0-5 0zm4.5 5L28 12a4 4 0 0 1 5 0z M44 5h17v8H44zm19 2h2v4h-2z"/><rect x="42" y="3" width="21" height="12" rx="3" fill="none" stroke="currentColor"/></svg>'
        document.body.append(chrome)
      })
      await screenshot('status-bar-simulation')
    }
    await edit.click()
    await page.getByRole('button', { name: '新增地點', exact: true }).click()
    const input = page.locator('.place-search input').first()
    await input.waitFor()
    assert.equal(await input.evaluate(element => getComputedStyle(element).fontSize), '16px')
    assert.deepEqual(errors, [])
    console.log(device, heights)
  } finally {
    await context.close()
  }
}

let browser
let server
let baselineServer
try {
  await mkdir(output, { recursive: true })
  server = await preview({ ...(baselineRoot && !fix5 && { root: baselineRoot }), preview: { port } })
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
  const devices = fix5 ? ['iphone', 'ipad-landscape', 'desktop'] : fix4B ? ['320', '375', 'ipad', 'desktop', '390']
    : fix3D ? ['320', '390'] : fix3C || fix4A || fix4C || fix4D ? ['320', '375', '390', 'desktop'] : fix3B ? ['320', '375', '390', 'ipad', 'desktop']
    : narrowChecks ? ['320', '375', '390'] : stage === 'f' ? ['desktop'] : ['iphone', 'desktop']
  const selectedDevice = args.find(arg => arg.startsWith('--device='))?.slice(9)
  if (stage === 'g') for (const device of devices) await verify(browser, origin, device, true)
  if (fix3B && (!selectedDevice || selectedDevice === '390')) await verify(browser, origin, '390', true)
  await seed()
  if (fix3A) for (const device of devices) await verify(browser, origin, device, false, true)
  for (const device of devices.filter(device => !selectedDevice || device === selectedDevice)) {
    if (fix3D || fix4A || fix4D) {
      await env.withSecurityRulesDisabled(admin => writeBatch(admin.firestore())
        .delete(doc(admin.firestore(), 'users', uid)).commit())
    }
    if (fix5 && device === 'desktop') {
      assert.ok(baselineRoot, 'Pass the original build directory for the desktop comparison')
      const baselineOrigin = `http://localhost:${port + 1}`
      baselineServer = await preview({ build: { outDir: baselineRoot }, preview: { port: port + 1 } })
      const before = await verify(browser, baselineOrigin, device)
      const after = await verify(browser, origin, device)
      assert.deepEqual(after, before, '1280px desktop positions changed')
      console.log('1280px desktop positions match the original build', JSON.stringify(after))
    } else await verify(browser, origin, device)
  }
} finally {
  await browser?.close()
  await env.cleanup()
  if (server) await new Promise(resolve => server.httpServer.close(resolve))
  if (baselineServer) await new Promise(resolve => baselineServer.httpServer.close(resolve))
}
