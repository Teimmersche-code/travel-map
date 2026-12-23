import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { Bytes, doc, getDoc, Timestamp, writeBatch } from 'firebase/firestore'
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
const stamp = Timestamp.now()
const places = [{ id: 'a', lat: 0.06, lng: 0.06 }, { id: 'b', lat: 0.06, lng: 0.14 }]
const [group] = planMapGroups(places)
const date = '2026-12-01T00:00:00Z'
const oldDate = '2023-07-01T00:00:00Z'
const emptyJob = { job: null, state: null }
const reports = []
const manifestRegion = (name, label, overrides = {}) => ({
  name, label, bbox: group.bbox, file: name + '.pmtiles', sizeBytes: 1_300_000, builtAt: date, ...overrides,
})
const cloudRegion = region => ({ ...region, file: mapOrigin + '/' + region.file })
const firstMap = manifestRegion('star-bay', '星灣')
const secondMap = manifestRegion('cloud-cape', '雲岬', { sizeBytes: 2_100_000 })
const mapJob = (maps, state, error = null, step = 'prepare') => ({
  id: 'fixture-' + maps[0].name, kind: 'build', maps, state, error,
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
const browser = await chromium.launch(process.env.TRAVEL_MAP_TEST_BROWSER
  ? { executablePath: process.env.TRAVEL_MAP_TEST_BROWSER } : { channel: 'msedge' })
await mkdir(output, { recursive: true })

async function seed(id, { regions = [], points = places, archived = false, photoFixture = false } = {}) {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore()
    const batch = writeBatch(db)
    batch.set(doc(db, 'trips', id), {
      name: '星灣散步', ownerUid: ownerId, memberUids: [ownerId, companion.localId],
      memberNames: { [ownerId]: '虛構擁有者', [companion.localId]: '虛構旅伴' },
      memberAuth: { [ownerId]: 'google', [companion.localId]: 'code' },
      memberLastSeen: { [ownerId]: stamp, [companion.localId]: stamp },
      timezone: 'Etc/UTC', startDate: null, endDate: null, countries: [], lastJoinCode: null,
      status: archived ? 'archived' : 'active', archivedAt: archived ? stamp : null, photosPurged: false,
      offlineRegions: regions, createdAt: stamp, updatedAt: stamp,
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
  const sizes = extra ? [390, 320, 1280] : [390]
  for (const width of sizes) {
    const height = width === 320 ? 667 : 844
    await page.setViewportSize({ width, height })
    await page.evaluate(large => { document.documentElement.dataset.fontSize = large ? 'large' : 'standard' }, width === 320)
    await page.evaluate(() => document.fonts.ready)
    const layout = await page.evaluate(() => {
      const clipped = [...document.querySelectorAll('html, body, .settings-sheet, .prepare-offline, .ui-group, .prepare-map-row, .prepare-step-label, .prepare-actions button')]
        .filter(node => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
        .map(node => [node.className || node.tagName, node.clientWidth, node.scrollWidth])
      const rows = document.querySelectorAll('.prepare-map-row, .prepare-step-label, .prepare-map-edit')
      const collisions = [...rows].filter(row => {
        const [left, right] = [...row.children].map(node => node.getBoundingClientRect())
        return right && right.width && left.right > right.left + 1 && left.bottom > right.top && right.bottom > left.top
      }).map(row => row.textContent)
      return { clipped, collisions }
    })
    assert.deepEqual(layout, { clipped: [], collisions: [] }, `${name} at ${width}px`)
    const fullHeight = await page.locator('.settings-sheet').evaluate(sheet => sheet.scrollHeight)
    if (fullHeight > height) await page.setViewportSize({ width, height: fullHeight })
    await page.locator('.settings-sheet').evaluate(sheet => { sheet.scrollTop = 0 })
    await page.screenshot({ path: output + `${name}-${width}.png`, fullPage: true, animations: 'disabled' })
  }
  await page.setViewportSize({ width: 390, height: 844 })
}

async function scenario(name, fixtures, verify) {
  if (only && !only.includes(name)) return
  const id = `pr8b-${name}`
  const state = { host: [], job: null, status: 200, manual: null, transfer: {}, archive: [], ...fixtures }
  await seed(id, state)
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'zh-TW' })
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
    if (url.hostname === '127.0.0.1' && ['8080', '9099'].includes(url.port)) return route.continue()
    if (url.origin === mapOrigin && url.pathname === '/manifest.json') {
      calls.manifest++
      return route.fulfill({ headers: cors, status: state.status, json: state.host })
    }
    if (url.origin === mapOrigin) {
      const file = url.pathname.slice(1)
      calls.downloads.push([file, url.searchParams.get('builtAt')])
      const region = state.host.find(item => item.file === file)
      assert.ok(region, `Unexpected map request ${file}`)
      const failure = state.transfer[file]
      if (failure === 'hold') {
        await state.release
        return route.abort()
      }
      if (typeof failure === 'number') return route.fulfill({ status: failure, headers: cors })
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
        if (state.abortSubmit) return route.abort('connectionfailed')
        if (state.postError) return route.fulfill({ headers: cors, ...state.postError })
        state.job = mapJob(requestBody.maps, 'queued')
        return route.fulfill({ status: 202, headers: cors, json: state.job })
      }
      if (url.pathname === '/nominatim/reverse') {
        calls.searches++
        assert.equal(url.searchParams.get('zoom'), '10')
        return route.fulfill({ headers: cors, json: {
          name: 'Star Bay', namedetails: { 'name:zh-Hant': '星灣', 'name:en': 'Star Bay' }, address: { country_code: 'xx' },
        } })
      }
    }
    calls.unexpected.push(request.url())
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  page.on('pageerror', error => errors.push(error.message))
  const identity = state.guest ? companion : owner
  try {
    await page.goto(origin + '/pr8b-fixture')
    await page.evaluate(async ({ apiKey, identity, providerId, archives }) => {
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
    }, { apiKey, identity, providerId, archives: state.archive })
    if (state.clock) await page.clock.install()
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
    await page.goto(`${origin}/trips/${id}/settings`)
    await entry.waitFor()
    assert.equal(await button('離線地圖').count(), 0)
    await verify({ page, context, state, calls, button, text, entry, open, back, fastClick, shoot, id })
    assert.deepEqual(calls.unexpected, [])
    assert.deepEqual(errors, [])
    reports.push({ name, manifest: calls.manifest, status: calls.status, posts: calls.post.length, downloads: calls.downloads.length })
  } finally {
    await context.close()
  }
}

try {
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
    await shoot('01-settings-reminder')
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
      await text('手機空間不足，還需要約 1 MB', false).waitFor()
      assert.deepEqual(calls.downloads, [])
      await shoot('12-download-space')
    })

  const savedOld = { ...cloudRegion(firstMap), builtAt: oldDate, sizeBytes: 450_000 }
  await scenario('update', { host: [firstMap], regions: [savedOld], archive: [savedOld] },
    async ({ calls, button, text, open, back, entry, shoot }) => {
      await entry.getByText('1 張地圖有新版本').waitFor()
      await open()
      await text('手機上是 2023/07 的版本，仍可離線使用').waitFor()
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
      assert.equal(calls.status, 1, 'The archived settings entry checks once; preparation performs no job polling')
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
  console.table(reports)
} finally {
  await browser.close()
  await new Promise(resolve => server.httpServer.close(resolve))
  await env.cleanup()
}
