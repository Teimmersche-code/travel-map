import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { Bytes, doc, getDoc, Timestamp, updateDoc, writeBatch } from 'firebase/firestore'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { planMapGroups } from '../src/offline/map-plan.ts'

// After npm run build, run with the Auth and Firestore Emulators for demo-travel-map.
const projectId = 'demo-travel-map'
const output = 'docs/screenshots/pr8b/'
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const mapOrigin = 'https://travel-map-ba5ce-tiles.web.app'
const workerOrigin = 'https://travel-map-shortlink.viatharos.workers.dev'
const apiKey = (await readFile('src/firebase/config.ts', 'utf8')).match(/apiKey: '([^']+)'/)[1]
const [ownerId] = JSON.parse((await readFile('firestore.rules', 'utf8')).match(/function tripCreators\(\)\s*\{\s*return (\[[^\]]+\])/)[1])
const only = process.argv.find(value => value.startsWith('--only='))?.slice(7).split(',')
const capture = !process.argv.includes('--no-screenshots')
const stamp = Timestamp.now()
const places = [{ id: 'a', lat: 0.06, lng: 0.06 }, { id: 'b', lat: 0.06, lng: 0.14 }]
const [group] = planMapGroups(places)
const date = '2026-12-01T00:00:00Z'
const oldDate = '2023-07-01T00:00:00Z'
const emptyJob = { job: null, state: null }
const deletingText = '刪除中，約需 1 分鐘，完成後會自動更新'
const reports = []
const manifestRegion = (name, label, overrides = {}) => ({
  name, label, bbox: group.bbox, file: name + '.pmtiles', sizeBytes: 1_300_000, builtAt: date, ...overrides,
})
const cloudRegion = region => ({ ...region, file: mapOrigin + '/' + region.file })
const firstMap = manifestRegion('star-bay', '星灣')
const secondMap = manifestRegion('cloud-cape', '雲岬', { sizeBytes: 2_100_000 })
let nextJob = 0
const mapJob = (maps, state, error = null, step = 'prepare') => ({
  id: 'fixture-' + ++nextJob, kind: 'build', maps, state, error,
  requestedAt: new Date().toISOString(), finishedAt: ['succeeded', 'failed'].includes(state) ? new Date().toISOString() : null,
  step: { key: step, index: step === 'download' ? 2 : 1, count: 5 },
})

async function auth(path, body, admin = false) {
  const response = await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/${path}?key=${apiKey}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(admin && { authorization: 'Bearer owner' }) }, body: JSON.stringify(body),
  })
  assert.ok(response.ok, `Local Auth Emulator ${path}: ${response.status}`)
  return response.json()
}

const email = 'pr8b-owner@example.invalid'
const providerId = 'pr8b-fixture-google'
await auth(`projects/${projectId}/accounts:batchCreate`, { users: [{
  localId: ownerId, email, displayName: '虛構擁有者', emailVerified: true,
  providerUserInfo: [{ providerId: 'google.com', email, displayName: '虛構擁有者', rawId: providerId }],
}] }, true)
const owner = await auth('accounts:signInWithIdp', { requestUri: origin, returnSecureToken: true,
  postBody: new URLSearchParams({ providerId: 'google.com', id_token: JSON.stringify({ sub: providerId, email, email_verified: true }) }).toString() })
const companion = await auth('accounts:signUp', { returnSecureToken: true })
assert.equal(owner.localId, ownerId)
const env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8080 } })
const browser = await chromium.launch({
  ...(process.env.TRAVEL_MAP_TEST_BROWSER ? { executablePath: process.env.TRAVEL_MAP_TEST_BROWSER } : { channel: 'msedge' }),
  args: ['--enable-unsafe-swiftshader'],
})
if (capture) await mkdir(output, { recursive: true })

async function seed(id, { regions = [], points = places, archived = false, photoFixture = false, startDate = null, emptyDay = false } = {}) {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore()
    const batch = writeBatch(db)
    batch.set(doc(db, 'trips', id), {
      name: '星灣散步', ownerUid: ownerId, memberUids: [ownerId, companion.localId],
      memberNames: { [ownerId]: '虛構擁有者', [companion.localId]: '虛構旅伴' },
      memberAuth: { [ownerId]: 'google', [companion.localId]: 'code' },
      memberLastSeen: { [ownerId]: stamp, [companion.localId]: stamp },
      timezone: 'Etc/UTC', startDate, endDate: null, countries: [], lastJoinCode: null,
      status: archived ? 'archived' : 'active', archivedAt: archived ? stamp : null, photosPurged: false,
      offlineRegions: regions, createdAt: stamp, updatedAt: stamp,
    })
    if (emptyDay) batch.set(doc(db, 'trips', id, 'days', 'empty'), {
      title: '空白的一天', date: null, color: '#416255', order: 0,
    })
    for (const point of points) batch.set(doc(db, 'trips', id, 'places', point.id), {
      lat: point.lat, lng: point.lng, name: point.id === 'a' ? '流光書屋' : '月影花園',
      category: 'sight', dayId: null, order: 0, plannedTime: null, stayMinutes: null,
      note: '', hours: '', price: '', links: [], checkInDate: null, checkOutDate: null, updatedBy: ownerId, updatedAt: stamp,
    })
    if (photoFixture) for (const point of points) batch.set(doc(db, 'trips', id, 'places', point.id, 'photos', 'photo'), {
      data: Bytes.fromUint8Array(Uint8Array.of(255, 216, 255, 217)), width: 1, height: 1,
      caption: '', order: 0, createdAt: stamp, createdBy: ownerId, updatedAt: stamp,
    })
    await batch.commit()
  })
}

async function serverRegions(id) {
  let regions
  await env.withSecurityRulesDisabled(async context => {
    regions = (await getDoc(doc(context.firestore(), 'trips', id))).get('offlineRegions')
  })
  return regions
}

async function screenshot(page, name, extra = false) {
  const sizes = Array.isArray(extra) ? extra : extra ? [390, 320, 1280] : [390]
  for (const width of sizes) {
    const height = width === 320 ? 667 : 844
    await page.setViewportSize({ width, height })
    await page.evaluate(large => { document.documentElement.dataset.fontSize = large ? 'large' : 'standard' }, width === 320)
    await page.evaluate(() => document.fonts.ready)
    const layout = await page.evaluate(() => {
      const clipped = [...document.querySelectorAll('html, body, .settings-sheet, .prepare-offline, .ui-group, .account-map-row, .prepare-map-row, .prepare-step-label, .prepare-actions button')]
        .filter(node => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
        .map(node => [node.className || node.tagName, node.clientWidth, node.scrollWidth])
      const rows = document.querySelectorAll('.account-map-row, .prepare-map-row, .prepare-step-label, .prepare-map-edit')
      const collisions = [...rows].filter(row => {
        const [left, right] = [...row.children].map(node => node.getBoundingClientRect())
        return right && right.width && left.right > right.left + 1 && left.bottom > right.top && right.bottom > left.top
      }).map(row => row.textContent)
      return { clipped, collisions }
    })
    assert.deepEqual(layout, { clipped: [], collisions: [] }, `${name} at ${width}px`)
    if (name === '01-settings-reminder') {
      const row = await page.locator('.prepare-settings-row').evaluate(element => {
        const [label, reminder, chevron] = [...element.children].map(node => node.getBoundingClientRect())
        const center = box => (box.top + box.bottom) / 2
        return {
          height: element.clientHeight,
          aligned: Math.abs(center(label) - center(reminder)) <= 1 && Math.abs(center(label) - center(chevron)) <= 1,
          ordered: label.right <= reminder.left && reminder.right < chevron.left,
        }
      })
      assert.ok(row.height >= 44 && row.aligned && row.ordered, `Setting alignment at ${width}px: ${JSON.stringify(row)}`)
    }
    const fullHeight = await page.locator('.settings-sheet').evaluate(sheet => sheet.scrollHeight)
    if (fullHeight > height) await page.setViewportSize({ width, height: fullHeight })
    await page.locator('.settings-sheet').evaluate(sheet => { sheet.scrollTop = 0 })
    if (capture) await page.screenshot({ path: output + `${name}-${width}.png`, fullPage: true, animations: 'disabled' })
  }
  await page.setViewportSize({ width: 390, height: 844 })
}

async function scenario(name, fixtures, verify) {
  if (only && !only.includes(name)) return
  const id = `pr8b-${name}`
  const state = { host: [], job: null, status: 200, manual: null, transfer: {}, archive: [], ...fixtures }
  if (!state.noTrips) await seed(id, state)
  const viewport = state.viewport ?? (state.ipad ? { width: 1194, height: 834 } : { width: 390, height: 844 })
  const apple = state.ipad ? 'iPad' : state.iphone ? 'iPhone' : undefined
  const context = await browser.newContext({
    viewport, serviceWorkers: 'block', locale: 'zh-TW',
    ...(state.workspace && { reducedMotion: 'reduce' }),
    ...(apple && { hasTouch: true, isMobile: true, userAgent: `Mozilla/5.0 (${apple}; CPU OS 18_0 like Mac OS X) Safari/604.1` }),
  })
  if (apple) await context.addInitScript(safeTop => {
    Object.defineProperty(navigator, 'standalone', { value: true })
    const applyInsets = () => {
      document.documentElement.style.setProperty('--screen-safe-top', `${safeTop}px`)
      document.documentElement.style.setProperty('--safe-bottom', '20px')
    }
    if (document.documentElement) applyInsets()
    else document.addEventListener('DOMContentLoaded', applyInsets, { once: true })
  }, state.iphone ? 47 : 24)
  const firestore = state.coldAccount ? Promise.withResolvers() : undefined
  const calls = { manifest: 0, status: 0, post: [], downloads: [], searches: 0, photos: [], deniedWrites: 0, unexpected: [] }
  const errors = []
  const cors = { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'Authorization, Content-Type' }
  await context.addInitScript(({ space }) => {
    const fetchOriginal = window.fetch
    window.fetch = async (...args) => {
      const response = await fetchOriginal(...args)
      if (response.headers.get('x-fixture-transfer') !== 'interrupt') return response
      await response.body?.cancel()
      let sent = false
      return new Response(new ReadableStream({ pull(controller) {
        if (!sent) { sent = true; controller.enqueue(Uint8Array.of(1)) }
        else controller.error(new TypeError('fixture interrupted'))
      } }, { highWaterMark: 0 }))
    }
    if (space !== undefined) navigator.storage.estimate = async () => ({ quota: space, usage: 0 })
  }, { space: state.space })

  if (state.delayArchives) await context.addInitScript(id => {
    const open = IDBFactory.prototype.open
    IDBFactory.prototype.open = function (name, ...args) {
      const request = open.call(this, name, ...args)
      if (name === 'travel-map-offline-v1' && location.pathname === '/') {
        const ready = Promise.withResolvers()
        const release = Promise.withResolvers()
        window.archiveReadStarted = ready.promise
        window.releaseArchiveRead = release.resolve
        Object.defineProperty(request, 'onsuccess', { set(handler) {
          request.addEventListener('success', event => {
            ready.resolve()
            void release.promise.then(() => handler.call(request, event))
          }, { once: true })
        } })
      }
      return request
    }
    window.tripCardHistory = []
    new MutationObserver(() => {
      const card = document.querySelector(`.ticket-list a[href="/trips/${id}"]`)
      if (card) window.tripCardHistory.push([card.textContent, card.getBoundingClientRect().height])
    }).observe(document, { subtree: true, childList: true, characterData: true })
  }, id)

  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === origin && url.pathname === '/pr8b-fixture') return route.fulfill({ contentType: 'text/html', body: '<title>Fixture</title>' })
    if (url.origin === origin && !/^\/(?:__maps_site|tiles)\//.test(url.pathname)) return route.continue()
    if (url.hostname === '127.0.0.1' && url.port === '8080' && url.pathname.endsWith('/documents:commit') &&
        request.method() === 'POST' && state.denyWrite) {
      calls.deniedWrites++
      return route.fulfill({ status: 403, headers: cors, json: {
        error: { code: 403, status: 'PERMISSION_DENIED', message: 'Fixture write rejected' },
      } })
    }
    if (url.hostname === '127.0.0.1' && url.port === '8080' && url.pathname.endsWith(':runAggregationQuery') && request.method() === 'POST') {
      const place = url.pathname.match(/\/places\/([^/]+):runAggregationQuery$/)?.[1]
      calls.photos.push(place)
      if (state.failPhoto === place) {
        await state.photoGate
        return route.fulfill({ status: 403, headers: cors, json: {
          error: { code: 403, status: 'PERMISSION_DENIED', message: 'Fixture photo count rejected' },
        } })
      }
    }
    if (url.hostname === '127.0.0.1' && ['8080', '9099'].includes(url.port)) {
      if (url.port === '8080' && firestore) await firestore.promise
      if (url.port === '8080' && state.failFirestore) return route.abort('connectionfailed')
      return route.continue()
    }
    // Firestore's transport probes reachability when the emulator connection fails.
    if (url.origin === 'https://www.google.com' && url.pathname === '/images/cleardot.gif') {
      if (state.failFirestore) return route.abort('connectionfailed')
      return route.fulfill({ contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAAAAACwAAAAAAQABAAA=', 'base64') })
    }
    if ((apple || state.workspace || state.coldAccount) && url.hostname === 'apis.google.com' && url.pathname === '/js/api.js') return route.abort()
    if (state.workspace && url.hostname === 'tiles.openfreemap.org') {
      const headers = { 'access-control-allow-origin': '*' }
      if (url.pathname === '/planet') return route.fulfill({ headers, json: {
        tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/fixture/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14,
      } })
      return route.fulfill({ headers, contentType: 'application/vnd.mapbox-vector-tile', body: Buffer.alloc(0) })
    }
    if (state.workspace && url.hostname === 'photon.komoot.io') {
      return route.fulfill({ headers: cors, json: { features: [] } })
    }
    if (url.origin === mapOrigin && url.pathname === '/manifest.json') {
      calls.manifest++
      return route.fulfill({ headers: cors, status: state.status, json: state.host })
    }
    if (url.origin === mapOrigin) {
      const file = url.pathname.slice(1)
      calls.downloads.push([file, url.searchParams.get('builtAt')])
      const failure = state.transfer[file]
      if (typeof failure === 'number') return route.fulfill({ status: failure, headers: cors })
      const region = state.host.find(item => item.file === file)
      assert.ok(region, `Unexpected map request ${file}`)
      if (failure === 'hold') {
        await state.release
        return route.abort()
      }
      return route.fulfill({ headers: { ...cors, 'access-control-expose-headers': 'x-fixture-transfer',
        ...(failure === 'interrupt' && { 'x-fixture-transfer': 'interrupt' }) },
      body: Buffer.alloc(failure === 'interrupt' ? 1 : region.sizeBytes) })
    }
    if (url.origin === workerOrigin) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
      if (url.pathname === '/maps/job') {
        assert.equal(request.method(), 'GET')
        assert.match(request.headers().authorization, /^Bearer .+/)
        calls.status++
        return route.fulfill({ headers: cors, json: state.manual ? { job: null, state: state.manual }
          : state.job ? { job: state.job, state: state.job.state } : emptyJob })
      }
      if (url.pathname === '/maps/jobs') {
        assert.equal(request.method(), 'POST')
        assert.match(request.headers().authorization, /^Bearer .+/)
        const requestBody = request.postDataJSON()
        calls.post.push(requestBody)
        if (state.abortSubmit) {
          if (state.acceptOnAbortOffset !== undefined) {
            state.job = { ...mapJob(requestBody.maps, 'running', null, 'download'),
              requestedAt: new Date(Date.now() + state.acceptOnAbortOffset).toISOString() }
          }
          return route.abort('connectionfailed')
        }
        if (state.postError) return route.fulfill({ headers: cors, ...state.postError })
        state.job = requestBody.kind === 'delete' ? {
          ...mapJob(requestBody.names.map(name => ({ name, label: state.host.find(map => map.name === name)?.label ?? name })), 'queued'),
          kind: 'delete',
        } : mapJob(requestBody.maps, 'queued')
        return route.fulfill({ status: 202, headers: cors, json: state.job })
      }
      if (url.pathname === '/nominatim/reverse') {
        calls.searches++
        assert.equal(url.searchParams.get('zoom'), '10')
        return route.fulfill({ headers: cors, json: {
          name: state.reverseEnglish ?? 'Star Bay', namedetails: { 'name:zh-Hant': '星灣' }, address: { country_code: 'xx' },
        } })
      }
      if (state.workspace && url.pathname === '/nominatim/search') {
        return route.fulfill({ headers: cors, json: [
          { name: '流光塔', lat: '0.18', lon: '0.08', display_name: '虛構星灣北岸', osm_id: 11, osm_type: 'node' },
          { name: '月影亭', lat: '-0.02', lon: '0.10', display_name: '虛構星灣南岸', osm_id: 12, osm_type: 'node' },
        ] })
      }
    }
    calls.unexpected.push(request.url())
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  page.on('pageerror', error => errors.push(error.message))
  const identity = state.noTrips ? await auth('accounts:signUp', { returnSecureToken: true }) : state.guest ? companion : owner
  try {
    await page.goto(origin + '/pr8b-fixture')
    await page.evaluate(async ({ apiKey, identity, providerId, archives, list, id }) => {
      async function seedStore(name, stores, write) {
        const db = await new Promise((resolve, reject) => {
          const open = indexedDB.open(name, 1)
          open.onupgradeneeded = () => {
            for (const [store, options] of stores) open.result.createObjectStore(store, options)
          }
          open.onsuccess = () => resolve(open.result)
          open.onerror = () => reject(open.error)
        })
        await new Promise((resolve, reject) => {
          const tx = db.transaction(stores.map(([store]) => store), 'readwrite')
          tx.oncomplete = resolve
          tx.onabort = () => reject(tx.error)
          write(tx)
        })
        db.close()
      }
      await seedStore('firebaseLocalStorageDb', [['firebaseLocalStorage', { keyPath: 'fbase_key' }]], tx => {
        tx.objectStore('firebaseLocalStorage').put({
          fbase_key: `firebase:authUser:${apiKey}:[DEFAULT]`,
          value: { uid: identity.localId, isAnonymous: !identity.email, emailVerified: !!identity.email,
            email: identity.email, displayName: identity.displayName,
            providerData: identity.email ? [{ uid: providerId, providerId: 'google.com', email: identity.email, displayName: identity.displayName }] : [],
            stsTokenManager: { refreshToken: identity.refreshToken, accessToken: identity.idToken, expirationTime: Date.now() + 3600000 } },
        })
      })
      if (archives.length) await seedStore('travel-map-offline-v1', [['regions'], ['blobs'], ['usage']], tx => {
        for (const region of archives) {
          const key = `fixture-${region.name}`
          tx.objectStore('regions').put({ region, backend: 'blob', key }, region.file)
          tx.objectStore('blobs').put(new Blob([new Uint8Array(region.sizeBytes)]), key)
        }
      })
      if (list?.preparation) {
        localStorage.setItem(`travel-map/prepared/${identity.localId}/${id}`, JSON.stringify(list.preparation))
      }
      if (list?.cachedHost) {
        localStorage.setItem('travel-map/maps-manifest', JSON.stringify({ fetchedAt: Date.now(), regions: list.cachedHost }))
      }
    }, { apiKey, identity, providerId, archives: state.archive, list: state.list, id })
    if (state.clock) await page.clock.install({ time: state.clock === true ? undefined : state.clock })
    const entry = page.getByRole('button', { name: /^準備離線/ })
    const button = name => page.getByRole('button', { name, exact: typeof name === 'string' })
    const text = (value, exact = typeof value === 'string') => page.getByText(value, { exact })
    const open = async () => {
      await entry.click()
      await page.getByRole('heading', { name: '準備離線', exact: true }).waitFor()
    }
    const back = () => button('關閉準備離線').click()
    const fastClick = locator => locator.evaluate(element => { element.click(); element.click() })
    const shoot = (image, extra) => screenshot(page, image, extra)
    if (state.coldAccount) {
      await page.goto(origin + '/settings')
      await button('離線地圖').waitFor()
    } else if (state.account || state.list) {
      await page.goto(origin)
      await page.locator(`a[href="/trips/${id}"]`).waitFor({ state: 'attached' })
      if (state.account) {
        await page.getByRole('link', { name: '帳號設定' }).click()
        await button('離線地圖').waitFor()
      }
    } else if (state.workspace) {
      await page.goto(`${origin}/trips/${id}`)
      await page.locator('.map[aria-busy=false]').waitFor()
    } else {
      await page.goto(`${origin}/trips/${id}/settings`)
      await entry.waitFor()
      assert.equal(await button('離線地圖').count(), 0)
    }
    await verify({ page, context, state, calls, button, text, entry, open, back, fastClick, shoot, id,
      releaseFirestore: firestore?.resolve })
    assert.deepEqual(calls.unexpected, [])
    assert.deepEqual(errors, [])
    reports.push({ name, manifest: calls.manifest, status: calls.status, posts: calls.post.length, downloads: calls.downloads.length })
  } finally {
    firestore?.resolve()
    await context.close()
  }
}

try {
  const orchard = manifestRegion('moon-orchard', '月影果園', { sizeBytes: 1_000_000 })
  const dunes = manifestRegion('white-dunes', '白沙丘')
  const pond = manifestRegion('silver-pond', '銀月池')
  const accountFixtures = {
    account: true, space: 1_000_000_000, host: [orchard, dunes, pond], regions: [cloudRegion(orchard)],
    archive: [cloudRegion(orchard), cloudRegion(pond)],
  }
  await scenario('account-owner', { ...accountFixtures, clock: true }, async ({
    button, calls, page, shoot, state, text, id,
  }) => {
    await button('離線地圖').click()
    const menu = name => page.locator(`summary[aria-label="${name}"]`)
    await text('主機上的地圖').waitFor()
    await menu('白沙丘主機操作').waitFor()
    await text('約 1 MB · 1 個行程使用').waitFor()
    assert.equal(await menu('月影果園主機操作').count(), 0)
    assert.equal(await page.locator('.account-profile, .profile-line').count(), 0)
    await shoot('c1-account-owner', [390, 320])
    await menu('月影果園裝置操作').click()
    await button('刪除').click()
    const phoneDialog = page.getByRole('dialog', { name: '刪除這台裝置上的地圖？' })
    await phoneDialog.getByText(/可以在「準備離線」重新下載/).waitFor()
    await shoot('c1-phone-confirm')
    await phoneDialog.getByRole('button', { name: '取消' }).click()

    await menu('白沙丘主機操作').click()
    await button('從主機刪除').click()
    const hostDialog = page.getByRole('dialog', { name: '從主機刪除地圖？' })
    await hostDialog.getByText(/仍可離線使用/).waitFor()
    await shoot('c1-host-confirm')
    await env.withSecurityRulesDisabled(async context => {
      await updateDoc(doc(context.firestore(), 'trips', id), { offlineRegions: [cloudRegion(orchard), cloudRegion(dunes)] })
    })
    await hostDialog.getByRole('button', { name: '從主機刪除' }).click()
    await text(/仍有未封存的行程使用/).waitFor()
    assert.deepEqual(calls.post, [], 'Re-check server usage after confirmation')
    assert.equal(await menu('白沙丘主機操作').count(), 0)

    await menu('銀月池主機操作').click()
    await button('從主機刪除').click()
    const queued = page.waitForResponse(response => response.url() === workerOrigin + '/maps/jobs')
    await hostDialog.getByRole('button', { name: '從主機刪除' }).click()
    await (await queued).finished()
    await text(deletingText).waitFor()
    assert.deepEqual(calls.post, [{ kind: 'delete', names: ['silver-pond'] }])
    await menu('銀月池主機操作').click()
    assert.equal(await button(/從主機刪除.*處理中/).isDisabled(), true)
    await page.keyboard.press('Escape')
    await shoot('c1-host-deleting')

    state.job = { ...state.job, state: 'failed', error: { code: 'token_invalid' }, finishedAt: new Date().toISOString() }
    await page.clock.fastForward(10_100)
    await text(/打包服務的鑰匙失效/).waitFor()
    await menu('銀月池主機操作').click()
    await button('從主機刪除').click()
    const retried = page.waitForResponse(response => response.url() === workerOrigin + '/maps/jobs')
    await hostDialog.getByRole('button', { name: '從主機刪除' }).click()
    await (await retried).finished()
    await text(deletingText).waitFor()
    const hostRow = page.locator('.ui-group').filter({ has: page.getByRole('heading', { name: '主機上的地圖' }) })
      .locator('.map-files > li').filter({ has: text('銀月池') })
    assert.equal(await hostRow.getByText(deletingText, { exact: true }).isVisible(), true)
    const statusBefore = calls.status
    state.host = [orchard, dunes]
    state.job = { ...state.job, state: 'succeeded', finishedAt: new Date().toISOString() }
    await page.clock.fastForward(10_100)
    await hostRow.waitFor({ state: 'detached' })
    await menu('銀月池裝置操作').waitFor()
    assert.equal(calls.status, statusBefore + 1)
    await page.clock.fastForward(30_100)
    assert.equal(calls.status, statusBefore + 1)
    assert.deepEqual(calls.downloads, [])
  })

  const companionOrchard = cloudRegion({ ...orchard, name: 'quiet-orchard', file: 'quiet-orchard.pmtiles' })
  await scenario('account-companion', {
    account: true, guest: true, space: 1_000_000_000, regions: [companionOrchard], archive: [companionOrchard, cloudRegion(pond)],
  }, async ({
    button, calls, context, page, shoot, text,
  }) => {
    await context.setOffline(true)
    await button('離線地圖').click()
    await text('這台裝置上的地圖').waitFor()
    await text('約 1 MB · 1 個行程使用').waitFor()
    assert.equal(await text('主機上的地圖').count(), 0)
    await shoot('c1-account-companion')
    await page.locator('summary[aria-label="月影果園裝置操作"]').click()
    await button('刪除').click()
    await page.getByRole('dialog').getByRole('button', { name: '刪除', exact: true }).click()
    await text('月影果園').waitFor({ state: 'hidden' })
    assert.deepEqual(calls.post, [])
    assert.equal(calls.status, 0)
  })

  const coldUsageFixture = name => {
    const map = cloudRegion(manifestRegion(name, '月影果園', { sizeBytes: 1_000_000 }))
    return { coldAccount: true, guest: true, regions: [map], archive: [map] }
  }
  await scenario('account-usage-cache-empty-offline', coldUsageFixture('offline-orchard'), async ({ button, context, page, text }) => {
    await context.setOffline(true)
    await button('離線地圖').click()
    await text('約 1 MB · 無法確認使用的行程').waitFor()
    await page.locator('summary[aria-label="月影果園裝置操作"]').click()
    await button('刪除').click()
    await page.getByRole('dialog', { name: '刪除這台裝置上的地圖？' }).waitFor()
  })

  await scenario('account-usage-cache-empty-then-used', coldUsageFixture('slow-orchard'), async ({ button, text, releaseFirestore }) => {
    await button('離線地圖').click()
    await text('約 1 MB · 無法確認使用的行程').waitFor()
    releaseFirestore()
    await text('約 1 MB · 1 個行程使用').waitFor()
  })

  await scenario('account-usage-server-empty', { ...coldUsageFixture('unused-orchard'), noTrips: true }, async ({ button, text, releaseFirestore }) => {
    await button('離線地圖').click()
    await text('約 1 MB · 無法確認使用的行程').waitFor()
    releaseFirestore()
    await text('約 1 MB · 沒有行程使用').waitFor()
  })

  await scenario('account-host-delete-usage-failure', { account: true, host: [firstMap, secondMap] }, async ({ page, button, state, text, calls }) => {
    await button('離線地圖').click()
    const bayMenu = page.locator('summary[aria-label="星灣主機操作"]')
    const capeMenu = page.locator('summary[aria-label="雲岬主機操作"]')
    await bayMenu.click()
    await button('從主機刪除').click()
    const confirm = page.getByRole('dialog', { name: '從主機刪除地圖？' }).getByRole('button', { name: '從主機刪除' })
    state.failFirestore = true
    await page.evaluate(() => window.dispatchEvent(new Event('offline')))
    await confirm.click()
    await page.getByRole('alert').filter({ hasText: '刪除失敗，請稍後重試' }).waitFor({ timeout: 20_000 })
    assert.deepEqual(calls.post, [])
    assert.equal(await bayMenu.isVisible(), true)
    assert.equal(await capeMenu.isVisible(), true)
    assert.equal(await text(/0 個行程使用/).count(), 2)

    state.failFirestore = false
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await bayMenu.click()
    await button('從主機刪除').click()
    const retried = page.waitForResponse(response => response.url() === workerOrigin + '/maps/jobs')
    await confirm.click()
    await (await retried).finished()
    await text(deletingText).waitFor()
    assert.deepEqual(calls.post, [{ kind: 'delete', names: ['star-bay'] }])
  })

  await scenario('account-host-open-usage-failure', { ...accountFixtures, coldAccount: true, failFirestore: true },
    async ({ page, button, text, releaseFirestore }) => {
      releaseFirestore()
      await button('離線地圖').click()
      await page.getByRole('alert').filter({ hasText: '無法確認哪些行程正在使用地圖，請稍後重試。' }).waitFor({ timeout: 20_000 })
      await text('白沙丘').waitFor()
      assert.equal(await page.locator('summary[aria-label$="主機操作"]').count(), 0)
    })

  await scenario('account-host-manifest-unavailable', { ...accountFixtures, status: 503 }, async ({ page, button, text }) => {
    await button('離線地圖').click()
    await page.getByRole('alert').filter({ hasText: '無法讀取伺服器地圖清單。' }).waitFor()
    assert.equal(await text('主機上沒有地圖。').count(), 0)
    assert.equal(await text('正在讀取主機上的地圖…').count(), 0)
  })

  const newerOrchard = { ...orchard, builtAt: '2026-12-20T00:00:00Z' }
  for (const ready of [false, true]) {
    const name = ready ? 'list-update' : 'list-unprepared'
    await scenario(name, {
      clock: new Date(2026, 11, 24, 12),
      startDate: '2027-01-28',
      host: [newerOrchard],
      status: ready ? 503 : 200,
      regions: [cloudRegion(orchard)],
      archive: [cloudRegion(orchard)],
      list: ready ? { preparation: { completedAt: 1, missingMaps: 0 }, cachedHost: [cloudRegion(newerOrchard)] } : {},
    }, async ({ page, calls, id }) => {
      const card = page.locator(`a[href="/trips/${id}"]`)
      await card.getByText(ready ? '地圖有新版本' : '還沒準備離線', { exact: true }).waitFor()
      await page.evaluate(() => document.fonts.ready)
      if (capture) await card.screenshot({ path: output + `c2-${name}-390.png`, animations: 'disabled' })
      assert.equal(calls.manifest, 1)
      assert.equal(calls.status, 0)
      assert.deepEqual(calls.downloads, [])
      assert.equal(await page.getByText('無法讀取伺服器地圖清單。').count(), 0)
    })
  }

  await scenario('list-waits-for-archives', {
    delayArchives: true, clock: new Date(2026, 11, 24, 12), startDate: '2027-01-28',
    host: [orchard], regions: [cloudRegion(orchard)], archive: [cloudRegion(orchard)],
    list: { preparation: { completedAt: 1, missingMaps: 0 } },
  }, async ({ page, id }) => {
    const card = page.locator(`a[href="/trips/${id}"]`)
    const mapCount = card.locator('dl div').filter({ hasText: '離線地圖' }).locator('dd')
    await page.evaluate(() => window.archiveReadStarted)
    await page.evaluate(() => document.fonts.ready)
    assert.equal((await mapCount.textContent()).trim(), '')
    const valueHeight = (await mapCount.boundingBox()).height
    await page.evaluate(() => window.releaseArchiveRead())
    await mapCount.getByText('1/1', { exact: true }).waitFor()
    assert.equal((await mapCount.boundingBox()).height, valueHeight)
    const history = await page.evaluate(() => window.tripCardHistory)
    assert.ok(history.length >= 2)
    assert.ok(history.every(([content]) => !/還沒準備離線|無法讀取/.test(content)), JSON.stringify(history))
  })

  const removedOrchard = cloudRegion({ ...orchard, name: 'removed-orchard', file: 'removed-orchard.pmtiles' })
  for (const [name, list, guest] of [
    ['companion', { cachedHost: [] }, true], ['owner', { cachedHost: [] }, false], ['unknown-host', {}, false],
  ]) {
    await scenario(`list-removed-map-${name}`, {
      clock: new Date(2026, 11, 24, 12), startDate: '2027-01-28', regions: [removedOrchard], status: 503, guest,
      list: { ...list, preparation: { completedAt: 1, missingMaps: 0 } },
    }, async ({ page, id }) => {
      const card = page.locator(`a[href="/trips/${id}"]`)
      await card.getByText('0/1', { exact: true }).waitFor()
      assert.equal(await card.getByText('還沒準備離線', { exact: true }).count(), name === 'unknown-host' ? 1 : 0)
    })
  }

  for (const [name, device, contentTop, sidebar] of [
    ['ipad-search-padding', { ipad: true }, 64, true],
    ['ipad-portrait-map-padding', { ipad: true, viewport: { width: 820, height: 1180 } }, 64, false],
    ['iphone-map-padding', { iphone: true }, 87, false],
    ['desktop-map-padding', { viewport: { width: 1280, height: 800 } }, 0, true],
  ]) {
    const points = [{ id: 'a', lat: 0.18, lng: 0.08 }, { id: 'b', lat: -0.02, lng: 0.08 }]
    const landscape = name === 'ipad-search-padding'
    await scenario(name, { workspace: true, points, ...device }, async ({ page, button }) => {
      await page.waitForFunction(({ contentTop, sidebar }) => {
        const map = document.querySelector('.map')?.getBoundingClientRect()
        const panel = document.querySelector('.trip-panel')?.getBoundingClientRect()
        const header = document.querySelector('.trip-heading')?.getBoundingClientRect()
        const marker = document.querySelector('.trip-marker-face')?.getBoundingClientRect()
        if (!map || !panel || !header || !marker || (panel.right <= map.left + 1) !== sidebar) return false
        const top = sidebar ? contentTop : Math.max(0, header.bottom - map.top)
        const bottom = sidebar ? 0 : Math.max(0, map.bottom - panel.top)
        const padding = top + Math.min(42, (map.height - top - bottom) / 4)
        return Math.abs(marker.top + marker.height / 2 - map.top - padding) <= 2 &&
          (!sidebar || marker.top >= contentTop)
      }, { contentTop, sidebar })

      await button('編輯行程內容').click()
      if (await button('知道了').isVisible()) await button('知道了').click()
      await button('新增地點').click()
      const search = page.getByRole('searchbox')
      await search.fill('星灣展望')
      await search.press('Enter')
      const all = button('看全部')
      await all.waitFor()
      await page.locator('.result-select').first().click()
      await all.click()
      await page.waitForFunction(({ padding, fadeBottom }) => {
        const pin = document.querySelector('.search-pin')?.getBoundingClientRect()
        const map = document.querySelector('.map')?.getBoundingClientRect()
        return pin && map && Math.abs(pin.top + pin.height / 2 - map.top - padding) <= 2 && pin.top >= fadeBottom
      }, { padding: landscape ? 104 : 40, fadeBottom: landscape ? contentTop : 0 })
      if (landscape && capture) {
        await page.evaluate(() => document.fonts.ready)
        await page.screenshot({ path: output + 'c3-ipad-search-1194.png', animations: 'disabled' })
      }
    })
  }

  await scenario('empty-day-delete', { workspace: true, emptyDay: true }, async ({ page, button }) => {
    await button('編輯行程內容').click()
    if (await button('知道了').isVisible()) await button('知道了').click()
    const middle = page.locator('.day-middle-label')
    if (await middle.getAttribute('aria-pressed') === 'false') await middle.click()
    await middle.click()
    const overview = page.getByRole('dialog', { name: '每一天' })
    await overview.locator('summary[aria-label="空白的一天的操作"]').click()
    await overview.getByRole('button', { name: '刪除', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '刪除這天？' })
    const remove = dialog.getByRole('button', { name: '刪除', exact: true })
    await remove.and(dialog.locator('button:enabled')).waitFor()
    assert.equal(await dialog.locator('p').count(), 0)
    assert.deepEqual(await dialog.getByRole('button').allTextContents(), ['刪除', '取消'])
    await page.evaluate(() => document.fonts.ready)
    if (capture) await page.screenshot({ path: output + 'c3-empty-day-delete-390.png', animations: 'disabled' })
    await remove.click()
    await dialog.waitFor({ state: 'hidden' })
    await overview.getByText('空白的一天', { exact: true }).waitFor({ state: 'hidden' })
  })

  await scenario('flow', { clock: true }, async ({ page, state, calls, button, text, entry, open, back, fastClick, shoot, id }) => {
    await open()
    const build = button('打包缺少的地圖（1 張）')
    await text('打包成「星灣」').waitFor()
    await page.waitForFunction(() => document.querySelector('.prepare-steps progress')?.value === 1)
    assert.equal(calls.status, 2, 'Settings and preparation each check status on entry')
    assert.equal(calls.manifest, 2, 'Settings and preparation each read the manifest on entry')
    assert.deepEqual(calls.downloads, [])
    await shoot('01-missing', true)
    await back()
    assert.match(await entry.getByText('缺 1 張地圖').textContent(), /缺 1 張/)
    await open()
    await text('打包成「星灣」').waitFor()
    await button('修改地圖名稱').click()
    await page.getByLabel('顯示名稱').fill('星灣步道')
    await button('儲存').click()
    const submittedAt = { manifest: calls.manifest, status: calls.status }
    await fastClick(build)
    await text('打包中').waitFor()
    assert.deepEqual(calls.post, [{ kind: 'build', maps: [{ name: 'star-bay', label: '星灣步道', bbox: group.bbox }] }])
    assert.equal(calls.manifest, submittedAt.manifest + 1)
    assert.equal(calls.status, submittedAt.status, 'Submission restarts polling without an immediate duplicate request')
    await shoot('02-building')
    state.job = { ...state.job, state: 'running', step: { key: 'download', index: 2, count: 5 } }
    await page.clock.fastForward(30_100)
    await page.waitForFunction(() => document.querySelector('progress[aria-label="打包進度"]')?.value === 0.1)
    state.host = [{ ...firstMap, label: '星灣步道' }]
    state.job = { ...state.job, state: 'succeeded', finishedAt: new Date().toISOString() }
    await page.clock.fastForward(30_100)
    await text('星灣步道（剛完成）').waitFor()
    assert.equal(calls.status, submittedAt.status + 2)
    assert.equal(calls.manifest, submittedAt.manifest + 2)
    assert.deepEqual(calls.downloads, [])
    await shoot('03-built')
    await fastClick(button(/^加入並下載/))
    await text('可以離線使用了').waitFor()
    assert.deepEqual(calls.downloads, [[firstMap.file, date]])
    assert.equal(calls.manifest, submittedAt.manifest + 3)
    assert.deepEqual(await serverRegions(id), [cloudRegion(state.host[0])])
    assert.equal(calls.searches, 1, 'The same naming point is cached across openings')
    await shoot('04-ready')
    assert.equal(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('travel-map/prepared/')).length), 1)
  })

  for (const [name, error, warning] of [
    ['minutes', { code: 'minutes_exhausted', resetsAt: '2027-01-01T08:00:00Z' }, /本月打包時間已用完/],
    ['key', { code: 'token_invalid' }, '打包服務的鑰匙失效，請依操作手冊更換'],
    ['failure', { code: 'failed' }, '打包失敗，請稍後重試'],
  ]) {
    const failed = mapJob([{ name: 'star-bay', label: '星灣', bbox: group.bbox }], 'failed', error)
    await scenario(name, { job: failed }, async ({ calls, button, text, open, shoot }) => {
      await open()
      await text(warning, false).waitFor()
      await button('重試打包').waitFor()
      assert.deepEqual(calls.post, [])
      assert.deepEqual(calls.downloads, [])
      await shoot('failure-' + name)
    })
  }

  await scenario('network', { abortSubmit: true, job: {
    ...mapJob([{ name: 'star-bay', label: '星灣', bbox: group.bbox }], 'succeeded'),
    requestedAt: '2025-01-01T00:00:00Z', finishedAt: '2025-01-01T00:01:00Z',
  } }, async ({ calls, button, text, open, shoot }) => {
    await open()
    await text('打包成「星灣」').waitFor()
    const observed = calls.status
    await button('打包缺少的地圖（1 張）').click()
    await text('暫時連不上打包服務，請稍後重試', false).waitFor()
    await button('重試打包').waitFor()
    assert.equal(calls.post.length, 1)
    assert.equal(calls.status, observed + 1)
    assert.deepEqual(calls.downloads, [])
    await shoot('failure-network')
  })

  const failed = mapJob([{ name: 'star-bay', label: '星灣', bbox: group.bbox }], 'failed', {
    code: 'too_large', name: 'star-bay', sizeBytes: 100_000_001,
  })
  await scenario('split', { job: failed }, async ({ calls, button, text, open, fastClick, shoot }) => {
    await open()
    await text('地圖太大，重試會分成兩張', false).waitFor()
    await text('缺 2 張').waitFor()
    await shoot('failure-too-large')
    await button('重試打包').evaluate(element => new Promise(resolve => {
      if (!element.disabled) return resolve()
      const observer = new MutationObserver(() => { if (!element.disabled) { observer.disconnect(); resolve() } })
      observer.observe(element, { attributes: true, attributeFilter: ['disabled'] })
    }))
    await fastClick(button('重試打包'))
    await text('打包中').waitFor()
    assert.equal(calls.post.length, 1)
    assert.deepEqual(calls.post[0].maps.map(item => item.bbox), planMapGroups(places, [], [], [group.bbox]).map(item => item.bbox))
    assert.equal(new Set(calls.post[0].maps.map(item => item.name)).size, 2)
    await shoot('05-split-retry')
  })

  await scenario('manual', { clock: true, manual: 'running' }, async ({ page, state, calls, button, text, open, shoot }) => {
    await open()
    const build = button('打包缺少的地圖（1 張）')
    await text('處理中').waitFor()
    await text('打包成「星灣」').waitFor()
    assert.ok(await build.isDisabled())
    await shoot('06-manual-processing')
    state.manual = null
    await page.clock.fastForward(30_100)
    await page.waitForFunction(() => !document.querySelector('.prepare-actions button')?.disabled)
    assert.equal(calls.status, 3)
    assert.deepEqual(calls.post, [])
  })

  const other = mapJob([{ name: 'other-bay', label: '遠灣', bbox: [1, 1, 1.1, 1.1] }], 'running', null, 'download')
  await scenario('other', { job: other }, async ({ calls, button, text, open, shoot }) => {
    await open()
    await text('正在打包其他地圖').waitFor()
    assert.ok(await button('打包缺少的地圖（1 張）').isDisabled())
    await shoot('07-other-trip')
    assert.deepEqual(calls.post, [])
  })

  const tooMany = Array.from({ length: 10 }, (_, index) => manifestRegion(`remote-${index}`, `遠灣 ${index + 1}`, {
    bbox: [index + 1, 1, index + 1.1, 1.1],
  }))
  await scenario('limit', { host: tooMany, regions: tooMany.map(cloudRegion) }, async ({ calls, button, text, open, shoot }) => {
    await open()
    await text('一個行程最多 10 張地圖').waitFor()
    assert.ok(await button('打包缺少的地圖（1 張）').isDisabled())
    await shoot('08-map-limit')
    assert.deepEqual(calls.post, [])
  })

  const twoMaps = { host: [firstMap, secondMap], regions: [firstMap, secondMap].map(cloudRegion) }
  await scenario('resume', { ...twoMaps, transfer: { [secondMap.file]: 'interrupt' } },
    async ({ state, calls, button, text, open, fastClick, shoot }) => {
      await open()
      await fastClick(button(/^下載地圖/))
      await text('下載中斷，有網路時按繼續下載', false).waitFor()
      await button(/^繼續下載（剩 1 張/).waitFor()
      assert.deepEqual(calls.downloads, [[firstMap.file, date], [secondMap.file, date]])
      await shoot('09-download-interrupted', true)
      delete state.transfer[secondMap.file]
      await fastClick(button(/^繼續下載/))
      await text('可以離線使用了').waitFor()
      assert.deepEqual(calls.downloads, [[firstMap.file, date], [secondMap.file, date], [secondMap.file, date]])
      await shoot('10-download-resumed')
    })

  await scenario('quota', { host: [firstMap], regions: [cloudRegion(firstMap)], transfer: { [firstMap.file]: 509 }, guest: true },
    async ({ calls, button, text, open, shoot }) => {
      await open()
      await button(/^下載地圖/).click()
      await text(/本月下載額度已用完.*請告知行程擁有者/).waitFor()
      await button(/^繼續下載/).waitFor()
      assert.deepEqual(calls.downloads, [[firstMap.file, date]])
      await shoot('11-download-509')
    })

  await scenario('space', { host: [firstMap], regions: [cloudRegion(firstMap)], space: 300_000 },
    async ({ calls, button, text, open, shoot }) => {
      await open()
      await button(/^下載地圖/).click()
      await text('裝置空間不足，還需要約 1 MB', false).waitFor()
      assert.deepEqual(calls.downloads, [])
      await shoot('12-download-space')
    })

  const savedOld = { ...cloudRegion(firstMap), builtAt: oldDate, sizeBytes: 450_000 }
  await scenario('update', { host: [firstMap], regions: [savedOld], archive: [savedOld] },
    async ({ calls, button, text, open, back, entry, shoot }) => {
      await entry.getByText('1 張地圖有新版本').waitFor()
      await open()
      await text('這台裝置上是 2023/07 的版本，仍可離線使用').waitFor()
      await shoot('13-update-available')
      await button(/^更新地圖/).click()
      await text('可以離線使用了').waitFor()
      assert.deepEqual(calls.downloads, [[firstMap.file, date]])
      await back()
      await entry.waitFor()
    })

  const older = { ...firstMap, builtAt: oldDate }
  await scenario('old', { host: [older], regions: [cloudRegion(older)], archive: [cloudRegion(older)] },
    async ({ calls, button, text, open, shoot }) => {
      await open()
      await text('已打包超過 1 年，可重新打包').waitFor()
      await shoot('14-old-map')
      await button('重新打包舊地圖（1 張）').click()
      await text('打包中').waitFor()
      assert.deepEqual(calls.post, [{ kind: 'build', maps: [{ name: older.name, bbox: older.bbox, label: older.label }] }])
      assert.deepEqual(calls.downloads, [])
    })

  const far = { id: 'far', lat: 0.65, lng: 0.65 }
  await scenario('companion', { host: [firstMap], regions: [cloudRegion(firstMap)], guest: true, points: [...places, far] },
    async ({ calls, button, text, open, entry, shoot }) => {
      await entry.getByText('1 張地圖未下載').waitFor()
      await open()
      await text('有 1 個地點不在離線地圖範圍內，可請行程擁有者補打包').waitFor()
      assert.equal(await button('星灣操作').count(), 0)
      assert.equal(await text('缺少地圖的地點').count(), 0)
      assert.equal(calls.status, 0)
      assert.equal(calls.searches, 0)
      await shoot('15-companion', true)
      await button(/^下載地圖/).click()
      await text('可以離線使用了').waitFor()
      assert.deepEqual(calls.downloads, [[firstMap.file, date]])
    })

  await scenario('archived', { archived: true, points: [...places, far], host: [], regions: [cloudRegion(firstMap)], archive: [cloudRegion(firstMap)] },
    async ({ calls, button, text, open, shoot }) => {
      await open()
      await text('已從主機刪除').waitFor()
      await text(/打包 · 已下載/).waitFor()
      assert.equal(await text('缺少地圖的地點').count(), 0)
      assert.equal(await button('星灣操作').count(), 0)
      assert.equal(calls.status, 0, 'Archived trips never query a packaging job')
      await shoot('16-archived')
    })

  await scenario('offline', { host: [firstMap], regions: [cloudRegion(firstMap)], archive: [cloudRegion(firstMap)] },
    async ({ page, context, calls, text, open, back, entry, shoot }) => {
      await open()
      await text('可以離線使用了').waitFor()
      await back()
      await entry.waitFor()
      await page.waitForFunction(() => document.querySelector('.prepare-settings-row'))
      await context.setOffline(true)
      const before = [calls.manifest, calls.status]
      await open()
      await text('可以離線使用了').waitFor()
      assert.deepEqual([calls.manifest, calls.status], before)
      assert.equal(await text('已從主機刪除').count(), 0)
      await shoot('17-offline')
    })

  const legacy = { ...firstMap, file: '/tiles/' + firstMap.file }
  delete legacy.label
  await scenario('upgrade', { host: [firstMap], regions: [legacy], archive: [legacy] },
    async ({ calls, button, text, open, shoot, id }) => {
      await open()
      await text('可以離線使用了').waitFor()
      await text(/打包 · 已下載/).waitFor()
      assert.equal(await button(/^下載地圖/).count(), 0)
      assert.deepEqual(calls.downloads, [])
      assert.deepEqual(await serverRegions(id), [legacy], 'Opening never rewrites the Firestore legacy URL')
      await shoot('18-legacy-upgrade')
    })

  await scenario('manifest', { status: 503 }, async ({ calls, button, text, open, shoot }) => {
    await open()
    await text('無法讀取伺服器地圖清單。', false).waitFor()
    assert.equal(await button(/^打包缺少的地圖/).count(), 0)
    assert.equal(await text('缺少地圖的地點').count(), 0)
    assert.equal(calls.searches, 0)
    await shoot('19-manifest-unavailable')
  })

  const removed = cloudRegion(manifestRegion('former-bay', '舊港'))
  await scenario('join', { host: [firstMap, secondMap], regions: [removed], denyWrite: true,
    points: [{ ...places[0] }, { id: 'c', lng: 0.65, lat: 0.65 }] }, async ({
    state, calls, button, text, open, fastClick, shoot, id,
  }) => {
    state.host = [firstMap, { ...secondMap, bbox: [0.6, 0.6, 0.7, 0.7] }]
    await open()
    const join = button(/^加入並下載（2 張/)
    await join.click()
    await text('離線地圖操作失敗。', false).waitFor()
    assert.ok(calls.deniedWrites >= 1, 'At least one transaction write was rejected')
    assert.deepEqual(calls.downloads, [])
    assert.deepEqual(await serverRegions(id), [removed])
    await shoot('20-join-write-failed')
    state.denyWrite = false
    await fastClick(join)
    await text('可以離線使用了').waitFor()
    assert.deepEqual(calls.downloads, [[secondMap.file, date], [firstMap.file, date]])
    assert.deepEqual(await serverRegions(id), [state.host[1], state.host[0]].map(cloudRegion))
    assert.equal(calls.manifest, 4)
  })

  await scenario('leave', { ...twoMaps, transfer: { [secondMap.file]: 'hold' } },
    async ({ page, state, calls, button, text, open, back, entry, shoot }) => {
      let release
      state.release = new Promise(resolve => { release = resolve })
      try {
        await open()
        await button(/^下載地圖/).click()
        await text(/打包 · 已下載/).waitFor()
        await text('下載中請停在這個畫面').waitFor()
        await page.waitForFunction(() => document.querySelector('progress[aria-label="雲岬下載進度"]'))
        await shoot('21-downloading')
        assert.equal(await button('星灣操作').count(), 0)
        await back()
        await entry.waitFor()
      } finally { release() }
      assert.deepEqual(calls.downloads, [[firstMap.file, date], [secondMap.file, date]])
      delete state.transfer[secondMap.file]
      await open()
      await text(/打包 · 已下載/).waitFor()
      await button(/^下載地圖/).click()
      await text('可以離線使用了').waitFor()
      assert.deepEqual(calls.downloads, [[firstMap.file, date], [secondMap.file, date], [secondMap.file, date]])
    })

  await scenario('photos', { photoFixture: true, failPhoto: 'a', host: [firstMap], regions: [cloudRegion(firstMap)] },
    async ({ state, calls, button, text, open, shoot }) => {
      let release
      state.photoGate = new Promise(resolve => { release = resolve })
      try {
        await open()
        await button(/^下載地圖/).waitFor()
        assert.deepEqual(calls.downloads, [])
      } finally { release() }
      await text('流光書屋的照片準備失敗').waitFor()
      await text('照片 1/1').waitFor()
      await shoot('22-photo-retry')
      state.failPhoto = null
      await button('重試').click()
      await text('照片 2/2').waitFor()
      assert.deepEqual(calls.photos, ['a', 'b', 'a'])
      assert.deepEqual(calls.downloads, [])
    })

  const largeMaps = Array.from({ length: 4 }, (_, index) => manifestRegion(`wide-bay-${index}`, `海灣 ${index + 1}`, { sizeBytes: 85_000_000 }))
  await scenario('large', { host: largeMaps, regions: largeMaps.map(cloudRegion) },
    async ({ calls, button, text, open, shoot }) => {
      await open()
      await button('下載地圖（約 340 MB）').waitFor()
      await text('下載量較大，建議分兩天、與旅伴錯開下載').waitFor()
      await shoot('23-download-volume')
      assert.deepEqual(calls.downloads, [])
    })

  const tenMaps = Array.from({ length: 10 }, (_, index) => manifestRegion(`bay-${index + 1}`, `海灣 ${index + 1}`))
  const tenCopies = tenMaps.map(map => cloudRegion({ ...map, builtAt: oldDate, sizeBytes: 64 }))
  await scenario('settings-row', { host: tenMaps, regions: tenCopies, archive: tenCopies },
    async ({ entry, shoot }) => {
      await entry.getByText('10 張地圖有新版本').waitFor()
      await shoot('01-settings-reminder', [390, 320])
    })

  await scenario('network-recovered', { abortSubmit: true, clock: true },
    async ({ page, state, calls, button, text, open, shoot }) => {
      await open()
      await button('打包缺少的地圖（1 張）').click()
      const warning = text('暫時連不上打包服務，請稍後重試', false)
      await warning.waitFor()
      state.job = mapJob(calls.post[0].maps, 'running', null, 'download')
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
        document.dispatchEvent(new Event('visibilitychange'))
        delete document.visibilityState
        document.dispatchEvent(new Event('visibilitychange'))
      })
      await text('打包中').waitFor()
      await warning.waitFor({ state: 'hidden' })
      await shoot('fix2-network-recovered')
      state.host = [firstMap]
      state.job = { ...state.job, state: 'succeeded', finishedAt: new Date().toISOString() }
      await page.clock.fastForward(30_100)
      await button(/^加入並下載/).click()
      await text('可以離線使用了').waitFor()
      assert.equal(await page.locator('.prepare-steps .danger-text').count(), 0)
      assert.equal(await warning.count(), 0)
      assert.equal(calls.post.length, 1)
      assert.deepEqual(calls.downloads, [[firstMap.file, date]])
    })

  for (const newJob of [true, false]) {
    const exhausted = { code: 'minutes_exhausted', resetsAt: '2027-01-01T08:00:00Z' }
    const failed = mapJob([{ name: firstMap.name, label: firstMap.label, bbox: firstMap.bbox }], 'failed', exhausted)
    await scenario(newJob ? 'network-recovered-failed' : 'network-keeps-previous-failure', {
      abortSubmit: true, job: newJob ? null : failed,
    }, async ({ page, state, calls, button, text, open }) => {
      await open()
      await button(newJob ? '打包缺少的地圖（1 張）' : '重試打包').click()
      const warning = text('暫時連不上打包服務，請稍後重試', false)
      await warning.waitFor()
      if (newJob) state.job = failed
      const status = page.waitForResponse(response => response.url() === workerOrigin + '/maps/job')
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await (await status).finished()
      if (newJob) {
        await text(/本月打包時間已用完，1\/1（五）恢復/).waitFor()
        await warning.waitFor({ state: 'hidden' })
      } else {
        await warning.waitFor()
        assert.equal(await text(/本月打包時間已用完/).count(), 0)
      }
      assert.equal(calls.post.length, 1)
    })
  }

  for (const acceptOnAbortOffset of [-60_000, 60_000]) {
    await scenario(`clock-${acceptOnAbortOffset}`, { abortSubmit: true, acceptOnAbortOffset },
      async ({ calls, button, text, open }) => {
        await open()
        await button('打包缺少的地圖（1 張）').click()
        await text('打包中').waitFor()
        assert.equal(await text('暫時連不上打包服務，請稍後重試', false).count(), 0)
        assert.equal(calls.post.length, 1)
        assert.equal(calls.status, 3)
      })
  }

  for (const guest of [false, true]) {
    await scenario(`removed-${guest ? 'companion' : 'owner'}`, {
      guest, host: [secondMap], regions: twoMaps.regions, archive: [cloudRegion(secondMap)], points: guest ? places : [],
    }, async ({ calls, text, open }) => {
      await open()
      await text('已從主機刪除').waitFor()
      await text('可以離線使用了').waitFor()
      assert.deepEqual(calls.downloads, [])
    })
  }

  await scenario('removed-during-download', twoMaps, async ({ state, calls, button, text, open, shoot }) => {
    await open()
    const download = button(/^下載地圖（約 3\.4 MB/)
    await download.waitFor()
    const before = calls.manifest
    state.host = [secondMap]
    state.transfer[firstMap.file] = 404
    await download.click()
    await text('已從主機刪除').waitFor()
    await text('可以離線使用了').waitFor()
    assert.equal(calls.manifest, before + 1)
    assert.deepEqual(calls.downloads, [[firstMap.file, date], [secondMap.file, date]])
    await shoot('fix2-download-removed')
  })

  await scenario('404-listed', { ...twoMaps, transfer: { [firstMap.file]: 404 } }, async ({
    state, calls, button, text, open,
  }) => {
    await open()
    await button(/^下載地圖/).click()
    await text('這張地圖已從主機刪除', false).waitFor()
    await button(/^繼續下載（剩 2 張/).waitFor()
    assert.deepEqual(calls.downloads, [[firstMap.file, date]])
    delete state.transfer[firstMap.file]
    await button(/^繼續下載/).click()
    await text('可以離線使用了').waitFor()
    assert.deepEqual(calls.downloads, [[firstMap.file, date], [firstMap.file, date], [secondMap.file, date]])
  })

  await scenario('404-later-removed', { ...twoMaps, archive: [cloudRegion(secondMap)], transfer: { [firstMap.file]: 404 } },
    async ({ page, context, state, calls, button, text, open }) => {
      await open()
      await button(/^下載地圖/).click()
      await page.getByRole('alert').filter({ hasText: '這張地圖已從主機刪除' }).waitFor()
      assert.equal(await page.locator('.prepare-steps .danger-text').count(), 1)
      assert.equal(await text('已從主機刪除').count(), 0)
      state.host = [secondMap]
      await context.setOffline(true)
      await page.waitForFunction(() => !navigator.onLine)
      await context.setOffline(false)
      await text('已從主機刪除').waitFor()
      await text('可以離線使用了').waitFor()
      assert.equal(await page.getByRole('alert').filter({ hasText: '這張地圖已從主機刪除' }).count(), 0)
      assert.equal(await page.locator('.prepare-steps .danger-text').count(), 0)
      assert.deepEqual(calls.downloads, [[firstMap.file, date]])
    })

  await scenario('offline-names', { points: [places[0]] }, async ({ page, context, calls, text, open, back, shoot }) => {
    await open()
    await text('星灣附近 · 1 個地點').waitFor()
    await back()
    await context.setOffline(true)
    const before = [calls.manifest, calls.status, calls.searches]
    await open()
    await text('星灣附近 · 1 個地點').waitFor()
    await text('打包成「星灣」').waitFor()
    assert.deepEqual([calls.manifest, calls.status, calls.searches], before)
    await shoot('fix2-offline-cached-name')
    await back()
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) if (key.startsWith('travel-map/map-titles/')) localStorage.removeItem(key)
    })
    await open()
    await text('1 個地點').waitFor()
    assert.equal(await text('地圖附近', false).count(), 0)
    assert.equal(await text('打包成「地圖」').count(), 0)
    assert.deepEqual([calls.manifest, calls.status, calls.searches], before)
  })

  const acrossBay = manifestRegion('moon-harbor', '月港', { bbox: [0.6, 0.6, 0.7, 0.7] })
  const jobMap = ({ name, label, bbox }) => ({ name, label, bbox })
  const repackFailed = mapJob([jobMap(firstMap)], 'failed', { code: 'failed' })
  const rebuildMessage = '重新打包失敗，舊地圖仍可使用'
  await scenario('build-failed-download', {
    host: [acrossBay], regions: [cloudRegion(acrossBay)],
    job: mapJob([jobMap(firstMap)], 'failed', { code: 'minutes_exhausted', resetsAt: '2027-01-01T08:00:00Z' }),
  }, async ({ page, calls, button, text, open, shoot }) => {
    await open()
    const warning = text(/本月打包時間已用完/)
    await warning.waitFor()
    assert.ok((await button('重試打包').getAttribute('class')).includes('ui-primary'))
    assert.ok((await button(/^下載地圖/).getAttribute('class')).includes('ui-secondary'))
    await shoot('fix2-build-failed-download')
    await button(/^下載地圖/).click()
    await page.getByRole('listitem').filter({ hasText: '月港' }).getByText(/打包 · 已下載/).waitFor()
    await warning.waitFor()
    assert.deepEqual(calls.downloads, [[acrossBay.file, date]])
  })

  await scenario('rebuild-failed-download', { ...twoMaps, archive: [cloudRegion(firstMap)], job: repackFailed },
    async ({ page, calls, button, text, entry, open, shoot }) => {
      await entry.getByText('1 張地圖未下載').waitFor()
      assert.equal(await entry.getByText('打包失敗').count(), 0)
      await open()
      const row = page.getByRole('listitem').filter({ has: page.getByText('星灣', { exact: true }) })
      await row.getByRole('alert').filter({ hasText: rebuildMessage }).waitFor()
      assert.equal(await button('重試打包').count(), 0)
      assert.ok((await button(/^下載地圖/).getAttribute('class')).includes('ui-primary'))
      await page.waitForFunction(() => document.querySelector('.prepare-steps progress')?.value === 1)
      await shoot('fix2-rebuild-failed-download')
      await button(/^下載地圖/).click()
      await text('可以離線使用了').waitFor()
      assert.equal(await page.locator('.prepare-steps .danger-text').count(), 0)
      assert.deepEqual(calls.downloads, [[secondMap.file, date]])
    })

  await scenario('rebuild-failed-build', {
    host: [acrossBay], regions: [cloudRegion(acrossBay)], archive: [cloudRegion(acrossBay)],
    reverseEnglish: 'Silver Dune',
    job: mapJob([jobMap(acrossBay)], 'failed', { code: 'failed' }),
  }, async ({ calls, button, text, open }) => {
    await open()
    const warning = text(rebuildMessage, false)
    await warning.waitFor()
    assert.equal(await button('重試打包').count(), 0)
    await button('打包缺少的地圖（1 張）').click()
    await text('打包中').waitFor()
    await warning.waitFor({ state: 'hidden' })
    assert.deepEqual(calls.post, [{ kind: 'build', maps: [{ ...jobMap(firstMap), name: 'silver-dune' }] }])
  })

  await scenario('rebuild-too-large', {
    host: [firstMap], regions: [cloudRegion(firstMap)], archive: [cloudRegion(firstMap)],
    job: mapJob([jobMap(firstMap)], 'failed', { code: 'too_large', name: firstMap.name, sizeBytes: 100_000_001 }),
  }, async ({ entry, text, button, open }) => {
    await open()
    await text('新版地圖太大，無法取代；舊地圖仍可使用', false).waitFor()
    await text('可以離線使用了').waitFor()
    assert.equal(await button('重試打包').count(), 0)
    await button('完成').click()
    await entry.waitFor()
    assert.equal(await entry.getByText('打包失敗').count(), 0)
  })

  await scenario('other-rebuild-failed', { host: [firstMap], job: repackFailed }, async ({ page, calls, button, text, open }) => {
    const checked = page.waitForResponse(response => new URL(response.url()).pathname === '/maps/job' && calls.status >= 2)
    await open()
    await checked
    await button(/^加入並下載/).waitFor()
    assert.equal(await text(/打包失敗/).count(), 0)
    await button(/^加入並下載/).click()
    await text('可以離線使用了').waitFor()
    assert.equal(await page.locator('.prepare-offline > [role="alert"]').count(), 0)
    assert.deepEqual(calls.post, [])
    assert.deepEqual(calls.downloads, [[firstMap.file, date]])
  })

  const oldMaps = twoMaps.host.map(region => ({ ...region, builtAt: oldDate }))
  await scenario('batch-rebuild-submit-failed', {
    host: oldMaps, regions: oldMaps.map(cloudRegion), archive: oldMaps.map(cloudRegion),
    postError: { status: 400, json: { error: 'invalid_request' } },
  }, async ({ page, state, calls, button, text, open }) => {
    await open()
    await button('重新打包舊地圖（2 張）').click()
    await page.waitForFunction(warning => [...document.querySelectorAll('.map-files [role="alert"]')]
      .filter(line => line.textContent.includes(warning)).length === 2, rebuildMessage)
    await text('可以離線使用了').waitFor()
    assert.equal(await button('重試打包').count(), 0)
    assert.deepEqual(calls.post, [{ kind: 'build', maps: oldMaps.map(jobMap) }])
    delete state.postError
    await button('重新打包舊地圖（2 張）').click()
    await text('打包中').waitFor()
    assert.equal(await text(rebuildMessage, false).count(), 0)
  })
  console.table(reports)
} finally {
  await browser.close()
  await new Promise(resolve => server.httpServer.close(resolve))
  await env.cleanup()
}
