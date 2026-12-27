import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { Bytes, doc, getDocFromServer, Timestamp, writeBatch } from 'firebase/firestore'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

// After npm run build, run with firebase emulators:exec --only auth,firestore --project demo-travel-map "node scripts/pr10-checks.mjs"
const projectId = 'demo-travel-map'
const apiKey = (await readFile('src/firebase/config.ts', 'utf8')).match(/apiKey: '([^']+)'/)[1]
const [uid] = JSON.parse((await readFile('firestore.rules', 'utf8')).match(/function tripCreators\(\)\s*\{\s*return (\[[^\]]+\])/)[1])
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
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

async function device(identity) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
  })
  await context.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === origin && url.pathname === '/fixture') return route.fulfill({ contentType: 'text/html', body: '<title>Fixture</title>' })
    if (url.origin === origin || url.hostname === '127.0.0.1' && ['8080', '9099'].includes(url.port)) return route.continue()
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
  await go(page, '/fixture')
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
  await checkDeletion(page)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await env.cleanup()
  await server.close()
}
