import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { Bytes, doc, getDocFromServer, Timestamp, writeBatch } from 'firebase/firestore'
import { chromium } from 'playwright-core'
import { createServer, preview } from 'vite'

// After npm run build, run with firebase emulators:exec --only auth,firestore --project demo-travel-map "node scripts/pr10-checks.mjs"
const projectId = 'demo-travel-map'
const apiKey = (await readFile('src/firebase/config.ts', 'utf8')).match(/apiKey: '([^']+)'/)[1]
const [uid] = JSON.parse((await readFile('firestore.rules', 'utf8')).match(/function tripCreators\(\)\s*\{\s*return (\[[^\]]+\])/)[1])
const worker = await readFile('dist/sw.js', 'utf8')
let revision
const server = await preview({
  preview: { host: '127.0.0.1', port: 0 },
  plugins: [{
    name: 'simulate-update',
    configurePreviewServer(server) {
      server.middlewares.use('/sw.js', (req, res) => {
        res.setHeader('Content-Type', 'text/javascript')
        res.setHeader('Cache-Control', 'no-store')
        res.end(revision ? worker.replace(/index.html",revision:"[^"]+"/, 'index.html",revision:"' + revision + '"') : worker)
      })
    },
  }],
})
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
const env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8080 } })
const browser = await chromium.launch({
  ...(process.env.TRAVEL_MAP_TEST_BROWSER ? { executablePath: process.env.TRAVEL_MAP_TEST_BROWSER } : { channel: 'msedge' }),
  args: ['--enable-unsafe-swiftshader'],
})
const email = 'pr10-owner@example.invalid'
const rawId = 'pr10-google'
const errors = []
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' })
const text = (page, value) => page.getByText(value, { exact: true })
const go = (page, path) => page.goto(origin + path)
async function read(path) {
  let result
  await env.withSecurityRulesDisabled(async admin => {
    result = (await getDocFromServer(doc(admin.firestore(), path))).data()
  })
  return result
}

async function auth(path, body, admin = false) {
  const response = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/' + path + '?key=' + apiKey, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(admin && { authorization: 'Bearer owner' }) },
    body: JSON.stringify(body),
  })
  assert.ok(response.ok, path + ' ' + response.status)
  return response.json()
}

async function device(identity, base = origin, serviceWorkers = 'block') {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
  })
  await context.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === base && url.pathname === '/fixture') return route.fulfill({ contentType: 'text/html', body: '<title>Fixture</title>' })
    if (url.origin === base || url.hostname === '127.0.0.1' && ['8080', '9099'].includes(url.port)) return route.continue()
    const headers = { 'access-control-allow-origin': '*' }
    if (url.pathname === '/manifest.json') return route.fulfill({ headers, json: [] })
    if (url.pathname === '/maps/job') {
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: { ...headers, 'access-control-allow-headers': 'authorization' } })
      }
      return route.fulfill({ headers, json: { job: null, state: null } })
    }
    if (url.hostname === 'tiles.openfreemap.org') {
      if (url.pathname === '/planet') return route.fulfill({ headers, json: {
        tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/fixture/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14,
      } })
      return route.fulfill({ headers, body: Buffer.alloc(0) })
    }
    if (url.hostname === 'www.google.com' && url.pathname === '/images/cleardot.gif') {
      return route.fulfill({ contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAAAAACwAAAAAAQABAAA=', 'base64') })
    }
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('dialog', dialog => dialog.accept())
  await page.goto(base + '/fixture')
  await page.evaluate(async ({ identity, apiKey, rawId }) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('firebaseLocalStorageDb', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('firebaseLocalStorage', { keyPath: 'fbase_key' })
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const tx = db.transaction('firebaseLocalStorage', 'readwrite')
    tx.objectStore('firebaseLocalStorage').put({
      fbase_key: 'firebase:authUser:' + apiKey + ':[DEFAULT]',
      value: {
        uid: identity.localId, isAnonymous: !identity.email, emailVerified: !!identity.email,
        email: identity.email, displayName: identity.displayName,
        providerData: identity.email ? [{ uid: rawId, providerId: 'google.com', email: identity.email, displayName: identity.displayName }] : [],
        stsTokenManager: { refreshToken: identity.refreshToken, accessToken: identity.idToken, expirationTime: Date.now() + 3600000 },
      },
    })
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error) })
    db.close()
  }, { identity, apiKey, rawId })
  return page
}

const trips = ['star', 'moon']
const labels = { star: '星', moon: '月' }
const tripPath = id => '/trips/' + id
const tripLink = (page, id) => page.locator('a[href="' + tripPath(id) + '"]')

async function seed() {
  await env.withSecurityRulesDisabled(async admin => {
    const db = admin.firestore()
    const batch = writeBatch(db)
    const stamp = Timestamp.now()
    for (const id of trips) {
      const label = labels[id]
      const trip = doc(db, 'trips', id)
      const data = {
        name: label + '河行程', startDate: null, endDate: null, timezone: 'Asia/Taipei', countries: [],
        ownerUid: uid, memberUids: [uid], memberNames: { [uid]: '虛構旅人' }, memberAuth: { [uid]: 'google' },
        memberLastSeen: { [uid]: stamp }, status: 'active', archivedAt: null, photosPurged: false,
        offlineRegions: [], createdAt: stamp, updatedAt: stamp,
      }
      batch.set(trip, data)
      batch.set(doc(trip, 'days', 'first'), { title: label + '河第一天', date: null, color: '#112233', order: 0 })
      const place = doc(trip, 'places', 'one')
      batch.set(place, {
        name: label + '河小屋', lat: 1, lng: 1, category: 'sight', dayId: 'first', order: 0,
        plannedTime: null, stayMinutes: null, note: '', hours: '', price: '', links: [],
        checkInDate: null, checkOutDate: null, updatedBy: uid, updatedAt: stamp,
      })
      batch.set(doc(place, 'photos', '0'), {
        data: Bytes.fromBase64String('R0lGODlhAQABAAAAACwAAAAAAQABAAA='), width: 1, height: 1,
        caption: label + '河照片', order: 0, createdAt: stamp, createdBy: uid, updatedAt: stamp,
      })
    }
    await batch.commit()
  })
}

async function measure(page) {
  const samples = []
  for (let i = 0; i < 5; i++) {
    await tripLink(page, 'star').waitFor()
    const start = performance.now()
    await tripLink(page, 'star').click()
    await Promise.all([
      page.locator('.day-tabs').waitFor(),
      text(page, '星河小屋').first().waitFor(),
    ])
    samples.push(Math.round(performance.now() - start))
    await page.getByLabel('返回我的行程').click()
  }
  console.log('列表至行程（ms）', samples, '中位數', samples.toSorted((a, b) => a - b)[2])
}

async function checkRoutes(page) {
  const back = page.getByLabel('返回我的行程')
  const settings = page.locator('.trip-title-link')
  const list = page.locator('.trip-list-scroll')
  const documentId = await page.evaluate(() => performance.timeOrigin)
  const checkDocument = async () => assert.equal(await page.evaluate(() => performance.timeOrigin), documentId)
  const openTrip = async id => {
    await tripLink(page, id).click()
    await text(page, labels[id] + '河小屋').first().waitFor()
  }
  const editTrip = async () => {
    await button(page, '編輯').click()
    await page.getByLabel('行程名稱').fill('未儲存的行程')
  }
  const confirm = async choice => {
    await button(page, choice).click()
    await button(page, choice).waitFor({ state: 'hidden' })
  }
  await openTrip('star')
  await settings.click()
  await editTrip()
  await page.goBack()
  await confirm('繼續編輯')
  assert.equal(new URL(page.url()).pathname, '/trips/star/settings')
  assert.equal(await page.getByLabel('行程名稱').inputValue(), '未儲存的行程')
  await page.goBack()
  await confirm('放棄')
  await settings.waitFor()
  await page.goForward()
  await page.getByLabel('返回行程地圖').click()
  await settings.waitFor()
  await page.evaluate(() => {
    const anchor = document.createElement('a')
    anchor.href = '/trips/star/settings#invite-traveler'
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
  })
  await page.waitForFunction(() => {
    const invite = document.getElementById('invite-traveler')
    return invite && invite.getBoundingClientRect().top < innerHeight
  })
  await page.getByLabel('返回行程地圖').click()
  await button(page, '編輯行程內容').click()
  await text(page, '星河小屋').first().click()
  await button(page, /^編輯資訊/).click()
  await page.getByLabel('名稱', { exact: true }).fill('未儲存的地點')
  await button(page, '取消').click()
  await confirm('繼續編輯')
  assert.equal(new URL(page.url()).pathname, '/trips/star')
  // The mobile editor covers the workspace header. Exercise its link handler directly.
  await back.evaluate(link => link.click())
  await confirm('放棄')
  await tripLink(page, 'star').waitFor()
  await page.getByLabel('帳號設定').evaluate(link => link.click())
  await button(page, '編輯個人資料').click()
  await page.getByLabel('顯示名稱').fill('未儲存的名稱')
  await page.goBack()
  await confirm('放棄')
  await button(page, '新增行程').click()
  await page.getByLabel('行程名稱').fill('未儲存的新行程')
  await page.goForward()
  await confirm('繼續編輯')
  assert.equal(new URL(page.url()).pathname, '/')
  await button(page, '取消').click()
  await confirm('放棄')
  await env.withSecurityRulesDisabled(async admin => {
    const db = admin.firestore()
    const batch = writeBatch(db)
    const data = await read('trips/star')
    for (let i = 0; i < 10; i++) batch.set(doc(db, 'trips', 'extra' + i), { ...data, name: '虛構旅程' + i })
    await batch.commit()
  })
  await tripLink(page, 'extra9').waitFor()
  await list.evaluate(async el => {
    el.scrollTop = 220
    await new Promise(resolve => requestAnimationFrame(resolve))
  })
  const top = await list.evaluate(el => el.scrollTop)
  assert.ok(top > 0)
  await page.getByLabel('帳號設定').click()
  await back.click()
  await tripLink(page, 'star').waitFor()
  assert.equal(await list.evaluate(el => el.scrollTop), top)
  await list.evaluate(el => { el.scrollTop = 0 })
  await page.locator('.list-topbar summary').click()
  await button(page, '我有邀請碼').click()
  await page.getByLabel('邀請連結或邀請碼').fill('star/abcdefghijklmnopqrstuv')
  await button(page, '確認邀請').click()
  await text(page, '你已經是這個行程的成員').waitFor()
  await page.getByRole('link', { name: '開啟行程' }).click()
  await button(page, '完成').click()
  await settings.waitFor()
  await back.click()
  await tripLink(page, 'star').waitFor()
  await checkDocument()
  console.log('通過 1、4 站內換頁、上一頁與下一頁、返回、捲動、未儲存詢問')
}

async function checkCleanup(owner) {
  // Use the unbundled SDK to inspect the live listener registry. The production
  // bundle minifies these private field names. Timing uses preview in both runs.
  const dev = await createServer({ server: { host: '127.0.0.1', port: 5174, hmr: false } })
  await dev.listen()
  const base = 'http://127.0.0.1:' + dev.httpServer.address().port
  const page = await device(owner, base)
  try {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext
      window.contexts = new Set()
      HTMLCanvasElement.prototype.getContext = function (...args) {
        const context = original.apply(this, args)
        if (context?.isContextLost && this.classList.contains('maplibregl-canvas')) window.contexts.add(context)
        return context
      }
    })
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 })
    const counts = async () => page.evaluate(async () => {
      const { db } = await import('/src/firebase/client.ts')
      const queries = db._firestoreClient._onlineComponents.eventManager.queries
      let listeners = 0
      queries.forEach((_, info) => { listeners += info.bu.length })
      return {
        listeners, maps: document.querySelectorAll('.maplibregl-map').length,
        canvases: document.querySelectorAll('canvas.maplibregl-canvas').length,
        webgl: [...window.contexts].filter(context => !context.isContextLost()).length,
        photos: document.querySelectorAll('.photo-strip img').length,
      }
    })
    let baseline
    for (let i = 0; i < 20; i++) {
      const id = trips[i % 2]
      const label = labels[id]
      const other = labels[trips[1 - i % 2]]
      await tripLink(page, id).click()
      await page.locator('.trip-workspace').waitFor()
      await page.locator('.maplibregl-canvas').waitFor()
      await text(page, label + '河小屋').first().click()
      await page.getByLabel('開啟照片 1：' + label + '河照片').waitFor()
      await page.locator('.photo-strip img').waitFor()
      assert.match(await page.locator('.trip-heading').innerText(), new RegExp(label + '河行程'))
      assert.doesNotMatch(await page.locator('.trip-workspace').innerText(), new RegExp(other + '河'))
      assert.equal(await page.getByLabel('開啟照片 1：' + other + '河照片').count(), 0)
      const active = await counts()
      assert.equal(active.maps, 1)
      assert.equal(active.webgl, 1)
      assert.equal(active.canvases, 1)
      assert.equal(active.photos, 1)
      await page.getByLabel('返回我的行程').click()
      await tripLink(page, id).waitFor()
      const deadline = Date.now() + 5000
      let after
      do {
        after = await counts()
        if (!after.maps && !after.canvases && !after.webgl && !after.photos && after.listeners === 2) break
        await page.waitForTimeout(50)
      } while (Date.now() < deadline)
      assert.deepEqual(after, { listeners: 2, maps: 0, canvases: 0, webgl: 0, photos: 0 })
      baseline ??= after
      assert.deepEqual(after, baseline)
      await page.evaluate(() => window.contexts.clear())
    }
    console.log('通過 2、3 交替進出 20 次，離開後', baseline)
    await page.context().setOffline(true)
    await page.waitForFunction(() => !navigator.onLine)
    for (const id of trips) {
      await tripLink(page, id).click()
      await text(page, labels[id] + '河小屋').first().click()
      await page.getByLabel('開啟照片 1：' + labels[id] + '河照片').waitFor()
      if (id === 'moon') {
        await button(page, '編輯行程內容').click()
        await button(page, /^編輯資訊/).click()
        await page.getByLabel('名稱', { exact: true }).fill('月河離線小屋')
        await button(page, '儲存').click()
      }
      await page.getByLabel('返回我的行程').click()
      await tripLink(page, 'star').waitFor()
    }
    assert.equal((await read('trips/moon/places/one')).name, '月河小屋')
    await page.context().setOffline(false)
    const deadline = Date.now() + 15000
    while ((await read('trips/moon/places/one')).name !== '月河離線小屋') {
      assert.ok(Date.now() < deadline, '離線修改未送出')
      await page.waitForTimeout(300)
    }
    assert.equal((await read('trips/star/places/one')).name, '星河小屋')
    console.log('通過 5 離線讀取兩個行程與照片，離開後重新連線送出修改')
    await page.getByLabel('帳號設定').evaluate(link => link.click())
    await button(page, '登出').click()
    await button(page, '使用 Google 登入').waitFor()
    assert.doesNotMatch(await page.locator('body').innerText(), /星河|月河|虛構旅人/)
    console.log('通過登出後清除畫面')
  } finally {
    await page.context().close()
    await dev.close()
  }
}

async function activateUpdate(page, version) {
  revision = version
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready
    const changed = new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
    await registration.update()
    await changed
  })
  await page.waitForTimeout(250)
}

async function checkUpdates(owner) {
  const page = await device(owner, origin, 'allow')
  const documents = []
  page.on('request', request => {
    if (request.isNavigationRequest()) documents.push(new URL(request.url()).pathname)
  })
  await go(page, '/?diag=1')
  await tripLink(page, 'star').waitFor()
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await tripLink(page, 'star').click()
  await button(page, '編輯行程內容').click()
  await text(page, '星河小屋').first().click()
  await button(page, /^編輯資訊/).click()
  await page.getByLabel('名稱', { exact: true }).fill('尚未儲存')
  await activateUpdate(page, 'pr10-simulated-update')
  assert.equal(await page.getByLabel('名稱', { exact: true }).inputValue(), '尚未儲存')
  assert.deepEqual(documents, ['/'])
  await page.goBack()
  await button(page, '繼續編輯').click()
  assert.equal(new URL(page.url()).pathname, '/trips/star')
  await page.goBack()
  await button(page, '放棄').click()
  await page.waitForFunction(() => sessionStorage.getItem('travel-map:reloaded-version')?.includes('pr10-simulated-update'))
  await page.waitForFunction(() => performance.getEntriesByType('navigation')[0].name.endsWith('/?diag=1'))
  await tripLink(page, 'star').waitFor()
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event('controllerchange')))
  await page.waitForTimeout(300)
  assert.deepEqual(documents, ['/', '/'])
  const events = await page.evaluate(() => JSON.parse(localStorage.getItem('travel-map:sync-diagnostics:events')))
  assert.equal(events.filter(row => row.message.startsWith('離開頁面：關閉資料庫')).length, 1)
  console.log('通過 7 新版啟用時保留編輯，返回列表先關閉 Firestore 並只重新載入一次')
  await page.context().close()
}

async function checkImportUpdates(owner) {
  const page = await device(owner, origin, 'allow')
  const documents = []
  page.on('request', request => {
    if (request.isNavigationRequest()) documents.push(new URL(request.url()).pathname)
  })
  const backup = {
    format: 'travel-map-trip', version: 1, exportedAt: '2026-12-06T00:00:00Z',
    trip: { name: '星灣散步', startDate: null, endDate: null, timezone: 'Asia/Taipei', offlineRegions: [], countries: [] },
    days: [], legs: [], legOptions: [],
    places: [{
      id: 'house', name: '星灣小屋', lat: 1, lng: 1, category: 'sight', dayId: 'missing', order: 0,
      plannedTime: null, stayMinutes: null, note: '', hours: '', price: '', links: [],
      checkInDate: null, checkOutDate: null,
    }],
  }
  const panel = page.getByRole('dialog', { name: '匯入行程' })
  const name = panel.getByLabel('匯入後的行程名稱')
  async function selectFile() {
    await tripLink(page, 'star').waitFor()
    await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated')
    await page.locator('.list-topbar summary').click()
    const chooser = page.waitForEvent('filechooser')
    await button(page, '匯入行程').click()
    await (await chooser).setFiles({
      name: 'fixture.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
    })
    await panel.waitFor()
    assert.equal(await name.inputValue(), '星灣散步（匯入）')
  }
  async function expectReload(version, count) {
    await page.waitForFunction(value => sessionStorage.getItem('travel-map:reloaded-version')?.includes(value), version)
    await tripLink(page, 'star').waitFor()
    await page.waitForTimeout(300)
    assert.deepEqual(documents, Array(count).fill('/'))
  }
  try {
    await go(page, '/')
    await selectFile()
    await activateUpdate(page, 'pr10-import-panel')
    assert.deepEqual(documents, ['/'])
    assert.equal(await name.inputValue(), '星灣散步（匯入）')
    await button(panel, '關閉').click()
    await expectReload('pr10-import-panel', 2)
    console.log('通過匯入面板保留預設名稱，取消後只重新載入一次')

    await selectFile()
    // The parent uses the write stream. Reject the subsequent child transaction.
    const commit = '**/documents:commit*'
    await page.route(commit, route => route.fulfill({
      status: 403, headers: { 'access-control-allow-origin': '*' },
      json: { error: { code: 403, status: 'PERMISSION_DENIED', message: 'Fixture write rejected' } },
    }))
    await button(panel, '匯入').click()
    const resume = button(page, '繼續匯入')
    await resume.waitFor()
    await button(page, '刪除未完成的行程').waitFor()
    await page.unroute(commit)
    await activateUpdate(page, 'pr10-import-retry')
    assert.deepEqual(documents, ['/', '/'])
    assert.ok(await resume.isVisible())
    await resume.click()
    await text(page, '已移到候選的地點').waitFor()
    await text(page, '星灣小屋').waitFor()
    await page.waitForTimeout(250)
    assert.deepEqual(documents, ['/', '/'])
    await page.getByLabel('帳號設定').click()
    await page.getByLabel('返回我的行程').click()
    await expectReload('pr10-import-retry', 3)
    console.log('通過匯入中途失敗保留重試，完成後保留候選清單，離開並返回列表才重新載入')
  } finally {
    await page.context().close()
  }
}

async function checkLazyFailures(owner) {
  for (const online of [true, false]) {
    const page = await device(owner)
    await page.route('**/assets/AccountStorage-*.js', route => route.abort())
    await go(page, '/')
    await tripLink(page, 'star').waitFor()
    if (!online) {
      await page.context().setOffline(true)
      await page.waitForFunction(() => !navigator.onLine)
    }
    await page.getByLabel('帳號設定').click()
    const notice = page.getByText('App 有新版本，請重新載入。')
    if (!online) {
      const offline = page.getByText('無法讀取裝置儲存資訊。')
      await offline.waitFor()
      assert.equal(await notice.count(), 0)
      assert.equal(await button(page, '重新載入').count(), 0)
      await page.context().setOffline(false)
      await page.waitForFunction(() => navigator.onLine)
      await offline.waitFor({ state: 'hidden' })
    }
    await notice.waitFor()
    await page.unroute('**/assets/AccountStorage-*.js')
    await button(page, '重新載入').click()
    await page.locator('.storage-usage-row').first().waitFor()
    assert.equal(await notice.count(), 0)
    await page.context().close()
  }
  console.log('通過延遲載入失敗的線上、離線及恢復網路提示，重新載入後畫面正常')
}

async function checkRedirects() {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const page = await context.newPage()
  await context.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin === origin) return route.continue()
    if (url.hostname === '127.0.0.1' && ['8080', '9099'].includes(url.port)) {
      if (url.pathname === '/emulator/auth/handler') return route.fulfill({ body: 'Fixture' })
      return route.continue()
    }
    if (url.hostname === 'travel-map-ba5ce.firebaseapp.com' && url.pathname === '/fixture') return route.fulfill({ body: 'Fixture' })
    if (url.hostname === 'travel-map-ba5ce.firebaseapp.com' && url.pathname !== '/sw.js') {
      const path = url.pathname.startsWith('/assets/') ? url.pathname : '/index.html'
      return route.fulfill({ response: await context.request.get(origin + path) })
    }
    if (url.hostname === 'travel-map-ba5ce.web.app' && route.request().isNavigationRequest()) {
      return route.fulfill({ body: 'Fixture' })
    }
    return route.abort()
  })
  try {
    await go(page, '/?diag=1')
    await button(page, '使用 Google 登入').click()
    await page.waitForURL(/\/emulator\/auth\/handler/)
    await go(page, '/')
    const events = await page.evaluate(() => JSON.parse(localStorage.getItem('travel-map:sync-diagnostics:events')))
    assert.ok(events.some(row => /^離開頁面：關閉資料庫（\d+ ms）$/.test(row.message)))
    const suffix = '/trips/star/settings?diag=1#invite-traveler'
    await page.goto('https://travel-map-ba5ce.firebaseapp.com' + suffix)
    await page.waitForURL('https://travel-map-ba5ce.web.app' + suffix)
    await page.goto('https://travel-map-ba5ce.firebaseapp.com/fixture', { waitUntil: 'commit' })
    const old = await page.evaluate(() => JSON.parse(localStorage.getItem('travel-map:sync-diagnostics:events')))
    assert.ok(old.some(row => /^離開頁面：關閉資料庫（\d+ ms）$/.test(row.message)))
    console.log('通過 Google 模擬器轉址及舊網址轉址前關閉 Firestore')
  } finally {
    await context.close()
  }
}

async function checkFullLoads(owner) {
  const page = await device(owner)
  await go(page, '/settings?diag=1')
  await page.locator('.storage-usage-row').first().waitFor()
  const checkClose = async () => {
    const events = await page.evaluate(() => JSON.parse(localStorage.getItem('travel-map:sync-diagnostics:events')))
    assert.ok(events.some(row => /^離開頁面：關閉資料庫（\d+ ms）$/.test(row.message)))
  }
  const time = await page.evaluate(() => performance.timeOrigin)
  await page.getByRole('switch').click()
  await page.waitForURL('**/settings?diag=0')
  await page.locator('.storage-usage-row').first().waitFor()
  assert.notEqual(await page.evaluate(() => performance.timeOrigin), time)
  await page.getByRole('switch').click()
  await page.waitForURL('**/settings?diag=1')
  await page.locator('.storage-usage-row').first().waitFor()
  await page.getByLabel('返回我的行程').click()
  await tripLink(page, 'star').click()
  await text(page, '星河小屋').first().waitFor()
  await page.getByLabel('返回我的行程').click()
  await page.getByLabel('帳號設定').click()
  await button(page, /^清除離線行程資料/).click()
  await page.getByText(/^已清除。/).waitFor()
  await checkClose()
  console.log('通過同步診斷與清除離線行程資料的整頁載入')
  await page.context().close()
}

async function checkDeletion(page) {
  await tripLink(page, 'moon').click()
  await page.locator('.trip-title-link').click()
  await button(page, '刪除行程').click()
  await tripLink(page, 'star').waitFor()
  assert.equal(new URL(page.url()).pathname, '/')
  await page.goBack()
  await tripLink(page, 'star').waitFor()
  assert.equal(new URL(page.url()).pathname, '/')
  assert.equal(await read('trips/moon'), undefined)
  console.log('通過 6 刪除後上一頁回到列表')
}

try {
  await auth('projects/' + projectId + '/accounts:batchCreate', { users: [{
    localId: uid, email, displayName: '虛構擁有者', emailVerified: true,
    providerUserInfo: [{ providerId: 'google.com', email, displayName: '虛構擁有者', rawId }],
  }] }, true)
  const owner = await auth('accounts:signInWithIdp', { requestUri: origin, returnSecureToken: true,
    postBody: new URLSearchParams({ providerId: 'google.com', id_token: JSON.stringify({ sub: rawId, email, email_verified: true }) }).toString() })
  assert.equal(owner.localId, uid)
  await seed()
  const page = await device(owner)
  await go(page, '/')
  await measure(page)
  await checkRoutes(page)
  await checkCleanup(owner)
  await checkDeletion(page)
  await checkUpdates(owner)
  await checkImportUpdates(owner)
  await checkLazyFailures(owner)
  await checkFullLoads(owner)
  await checkRedirects()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await env.cleanup()
  await server.close()
}
