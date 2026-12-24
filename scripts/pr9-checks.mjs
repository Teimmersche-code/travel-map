import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { Bytes, doc, getDocFromServer, setDoc, Timestamp, writeBatch } from 'firebase/firestore'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

// After npm run build, run with firebase emulators:exec --only auth,firestore --project demo-travel-map "node scripts/pr9-checks.mjs"
const projectId = 'demo-travel-map'
const output = 'docs/screenshots/pr9'
const apiKey = (await readFile('src/firebase/config.ts', 'utf8')).match(/apiKey: '([^']+)'/)[1]
const [uid] = JSON.parse((await readFile('firestore.rules', 'utf8')).match(/function tripCreators\(\)\s*\{\s*return (\[[^\]]+\])/)[1])
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
const env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8080 } })
const browser = await chromium.launch({
  ...(process.env.TRAVEL_MAP_TEST_BROWSER ? { executablePath: process.env.TRAVEL_MAP_TEST_BROWSER } : { channel: 'msedge' }),
  args: ['--enable-unsafe-swiftshader'],
})
const email = 'pr9-owner@example.invalid'
const rawId = 'pr9-google'
const errors = []
const map = {
  name: 'star-bay', label: '星灣', file: 'star-bay.pmtiles', bbox: [0, 0, 1, 1],
  sizeBytes: 100000, builtAt: '2026-12-01T00:00:00Z',
}
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' })
const text = (page, value) => page.getByText(value, { exact: true })
const go = (page, path) => page.goto(origin + path)
const account = page => page.locator('.profile-line')
const size = page => page.locator('.storage-usage-row').first().locator('dd')
const clear = page => button(page, /^清除離線行程資料/)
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
    if (url.pathname === '/manifest.json') return route.fulfill({ headers, json: [map] })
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

async function capture(page, label) {
  const viewport = page.viewportSize()
  for (const font of ['standard', 'large']) {
    if (await account(page).count()) await button(page, font === 'large' ? '大' : '標準').click()
    await page.evaluate(size => {
      document.documentElement.dataset.fontSize = size
      window.scrollTo(0, 0)
    }, font)
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map(img => img.decode()))
    })
    const height = await page.locator('.sheet').evaluate(node => node.scrollHeight)
    await page.setViewportSize({ ...viewport, height })
    const problems = await page.evaluate(() => {
      const issues = []
      if (document.documentElement.scrollWidth > innerWidth) issues.push('horizontal overflow')
      if (/手機|行程副本/.test(document.body.innerText)) issues.push('old wording')
      for (const element of document.querySelectorAll('.storage-pair, .storage-usage-row small, .ui-card-action, .account-maps h1, .account-maps h2, .account-maps button')) {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) {
          const range = document.createRange()
          range.selectNodeContents(walker.currentNode)
          if (range.getClientRects().length > 1) issues.push(element.textContent)
        }
        if (element.scrollWidth > element.clientWidth + 1) issues.push(element.textContent)
      }
      return issues
    })
    assert.deepEqual(problems, [], label + ' ' + font + ' ' + problems.join(', '))
    if (label === 'join') {
      const gap = await text(page, '名稱與頭像可在帳號設定修改').evaluate(note => {
        const line = document.createRange()
        line.selectNodeContents(note.parentElement.firstChild)
        return note.getBoundingClientRect().top - line.getBoundingClientRect().bottom
      })
      assert.ok(gap >= 0 && gap <= 8, font + ' ' + gap + ' px')
      console.log('加入畫面 ' + font + ' 兩行間距 ' + gap + ' px')
      await page.screenshot({ path: output + '/' + label + '-' + font + '.png', fullPage: true, animations: 'disabled' })
    }
    await page.setViewportSize(viewport)
  }
  if (await account(page).count()) await button(page, '標準').click()
  await page.evaluate(() => { document.documentElement.dataset.fontSize = 'standard' })
}

async function edit(page, name, portrait) {
  await button(page, '編輯個人資料').click()
  const editor = page.getByRole('dialog', { name: '編輯個人資料' })
  await editor.getByLabel('顯示名稱').fill(name)
  if (portrait) await button(editor, portrait).click()
  await button(editor, '儲存').click()
  await editor.waitFor({ state: 'hidden' })
  await account(page).getByText(name, { exact: true }).waitFor()
}

async function checkProfileEditing(page, other) {
  await go(page, '/settings')
  await edit(page, '舊名字', '狐狸・墨鏡')
  await go(page, '/fixture')
  await go(other, '/settings')
  await edit(other, '新名字', '熊・漁夫帽')

  const gate = Promise.withResolvers()
  const firestore = 'http://127.0.0.1:8080/**'
  const delay = async route => {
    await gate.promise
    await route.continue()
  }
  await page.route(firestore, delay)
  const editor = page.getByRole('dialog', { name: '編輯個人資料' })
  const name = editor.getByLabel('顯示名稱')
  try {
    await go(page, '/settings')
    await account(page).getByText('舊名字').waitFor()
    console.log('7. 快取顯示舊名字，伺服器回應仍在等待中')
    await button(page, '編輯個人資料').click()
    assert.equal(await editor.count(), 0, '伺服器回應前不可用快取開啟表單')
    await text(page, '正在讀取個人資料…').waitFor()
  } finally {
    gate.resolve()
    await page.unrouteAll({ behavior: 'wait' })
  }
  await editor.waitFor()
  assert.equal(await name.inputValue(), '新名字')
  assert.equal(await editor.locator('.profile-avatar-preview [data-avatar]').getAttribute('data-avatar'), 'p03')
  await name.fill('尚未儲存的名字')
  await button(editor, '狗・圍巾').click()
  const save = button(editor, '儲存')
  for (const offline of [true, false]) {
    await page.context().setOffline(offline)
    await page.waitForFunction(value => navigator.onLine === value, !offline)
    await editor.waitFor()
    assert.equal(await save.isDisabled(), offline)
    assert.equal(await name.inputValue(), '尚未儲存的名字')
    assert.equal(await editor.locator('.profile-avatar-preview [data-avatar]').getAttribute('data-avatar'), 'p02')
  }
  console.log('7. 等候伺服器新名字與頭像，斷線及重連後保留編輯內容')
  await page.context().close()
}

async function empty(page) {
  await size(page).filter({ hasText: /^無$/ }).waitFor()
  assert.equal(await clear(page).innerText(), '清除離線行程資料')
  assert.ok(await clear(page).isDisabled())
}

async function invite(page) {
  await button(page, '邀請旅伴').click()
  const link = page.getByLabel('邀請連結', { exact: true })
  await link.waitFor()
  return new URL(await link.inputValue()).pathname
}

async function join(page) {
  await page.getByRole('checkbox').check()
  await button(page, '加入行程').click()
  await text(page, '已加入行程').waitFor()
}

async function addPhoto(id) {
  await env.withSecurityRulesDisabled(async admin => {
    const db = admin.firestore()
    const place = doc(db, 'trips', id, 'places', 'star')
    const stamp = Timestamp.now()
    const batch = writeBatch(db)
    batch.set(place, {
      name: '流光書屋', lat: 0.06, lng: 0.06, category: 'sight', dayId: null, order: 0,
      plannedTime: null, stayMinutes: null, note: '', hours: '', price: '', links: [],
      checkInDate: null, checkOutDate: null, updatedBy: uid, updatedAt: stamp,
    })
    batch.set(doc(place, 'photos', 'photo'), {
      data: Bytes.fromUint8Array(Uint8Array.of(255, 216, 255, 217)), width: 1, height: 1,
      caption: '', order: 0, createdAt: stamp, createdBy: uid, updatedAt: stamp,
    })
    await batch.commit()
  })
}

try {
  await mkdir(output, { recursive: true })
  await auth('projects/' + projectId + '/accounts:batchCreate', { users: [{
    localId: uid, email, displayName: '虛構擁有者', emailVerified: true,
    providerUserInfo: [{ providerId: 'google.com', email, displayName: '虛構擁有者', rawId }],
  }] }, true)
  const owner = await auth('accounts:signInWithIdp', { requestUri: origin, returnSecureToken: true,
    postBody: new URLSearchParams({ providerId: 'google.com', id_token: JSON.stringify({ sub: rawId, email, email_verified: true }) }).toString() })
  assert.equal(owner.localId, uid)
  const guest = await auth('accounts:signUp', { returnSecureToken: true })
  const returning = await auth('accounts:signUp', { returnSecureToken: true })
  const host = await device(owner)
  const first = await device(guest)
  const repeat = await device(returning)
  await checkProfileEditing(await device(owner), host)
  await go(host, '/settings')
  await edit(host, '星港旅人', '狐狸・墨鏡')
  await host.reload()
  await account(host).getByText('星港旅人').waitFor()
  await account(host).locator('[data-avatar="p04"]').waitFor()
  await empty(host)
  await capture(host, 'account')
  await go(host, '/')
  await host.locator('.list-topbar [data-avatar="p04"]').waitFor()
  await button(host, '新增行程').click()
  await host.getByLabel('行程名稱').fill('星港散步')
  await button(host, '建立').click()
  await host.waitForURL(/\/trips\/[^/]+$/)
  const path = new URL(host.url()).pathname
  const id = path.split('/').at(-1)
  const settings = path + '/settings'
  const copy = () => read('trips/' + id)
  const created = await copy()
  assert.equal(created.memberNames[uid], '星港旅人')
  assert.equal(created.memberAvatars[uid], 'p04')
  console.log('1. 無行程編輯、重載、建立行程帶入名稱與頭像通過')

  await go(host, settings)
  await text(host, '星港旅人（你）').waitFor()
  const firstLink = await invite(host)
  await go(first, firstLink)
  await first.getByLabel('顯示名稱').fill('月灣旅人')
  await join(first)
  assert.equal((await read('users/' + guest.localId)).name, '月灣旅人')
  assert.equal((await copy()).memberNames[guest.localId], '月灣旅人')
  await env.withSecurityRulesDisabled(admin => setDoc(doc(admin.firestore(), 'users', returning.localId),
    { name: '雲岬旅人', avatar: 'p07', updatedAt: Timestamp.now() }))
  await go(repeat, await invite(host))
  await repeat.getByText(/^將以「雲岬旅人」加入/).waitFor()
  await text(repeat, '名稱與頭像可在帳號設定修改').waitFor()
  assert.equal(await repeat.getByLabel('顯示名稱').count(), 0)
  await capture(repeat, 'join')
  await join(repeat)
  await text(host, '雲岬旅人').waitFor()
  assert.equal((await copy()).memberAvatars[returning.localId], 'p07')
  assert.equal(await button(host, '編輯個人資料').count(), 0)
  await capture(host, 'members')
  console.log('3. 首次加入建立個人資料，已有個人資料直接加入，成員清單無鉛筆')
  await addPhoto(id)
  await go(first, '/settings')
  await empty(first)
  await capture(first, 'empty')
  console.log('6. 有行程但未打開時顯示無，清除按鈕停用')
  await go(host, '/settings')
  await empty(host)
  await button(host, '計算').click()
  await button(host, '重新計算').waitFor()
  await size(host).filter({ hasText: /^約 |^無法估計/ }).waitFor()
  await host.evaluate(async region => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('travel-map-offline-v1')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const tx = db.transaction(['regions', 'blobs'], 'readwrite')
    const file = 'https://travel-map-ba5ce-tiles.web.app/' + region.file
    tx.objectStore('regions').put({ region: { ...region, file }, backend: 'blob', key: 'fixture' }, file)
    tx.objectStore('blobs').put(new Blob([new Uint8Array(region.sizeBytes)]), 'fixture')
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error) })
    db.close()
  }, map)
  await button(host, '離線地圖').click()
  await host.getByLabel('星灣裝置操作').waitFor()
  await host.getByLabel('星灣主機操作').waitFor()
  await host.getByLabel('星灣裝置操作').click()
  await button(host, '刪除').waitFor()
  await capture(host, 'maps')
  await go(first, settings)
  await go(host, '/settings')
  await edit(host, '星港領隊')
  await text(first, '星港領隊').waitFor()
  await go(host, settings)
  await button(host, '封存行程').click()
  await button(host, '取消封存').waitFor()
  await go(host, '/settings')
  await edit(host, '星港嚮導', '熊・漁夫帽')
  const archived = await copy()
  assert.equal(archived.memberNames[uid], '星港領隊')
  assert.equal(archived.memberAvatars[uid], 'p04')
  await go(host, settings)
  await text(host, '星港嚮導（你）').waitFor()
  await button(host, '取消封存').click()
  await button(host, '封存行程').waitFor()
  const unarchived = await copy()
  await text(first, '星港嚮導').waitFor()
  await first.locator('.member-profile-line').filter({ hasText: '星港嚮導' }).locator('[data-avatar="p03"]').waitFor()
  assert.equal(unarchived.status, 'active')
  assert.ok((await copy()).updatedAt.isEqual(unarchived.updatedAt))
  console.log('4. 旅伴看到改名，封存期間副本維持舊值，取消封存後更新名稱與頭像')

  await button(first, /^準備離線/).click()
  await text(first, '照片 1/1').waitFor()
  await go(first, '/settings')
  await size(first).filter({ hasText: /^約 |^無法估計/ }).waitFor()
  await first.context().setOffline(true)
  await first.waitForFunction(() => !navigator.onLine)
  await button(host, '刪除行程').click()
  await host.waitForURL(origin + '/')
  await host.locator('.list-topbar [data-avatar="p03"]').waitFor()
  assert.equal(await copy(), undefined)
  await go(host, '/settings')
  await account(host).getByText('星港嚮導').waitFor()
  await account(host).locator('[data-avatar="p03"]').waitFor()
  console.log('2. 刪除最後一個行程後名稱與頭像保留')
  await first.context().setOffline(false)
  await first.waitForFunction(() => navigator.onLine)
  await go(first, '/')
  await text(first, '請擁有者傳邀請連結給你').waitFor()
  await go(first, '/settings')
  await size(first).filter({ hasText: /^約 |^無法估計|^無$/ }).waitFor()
  await first.getByText('正在確認未同步的變更…').waitFor({ state: 'hidden' })
  const before = await size(first).innerText()
  console.log('5. 行程已刪除，旅伴恢復連線後離線行程資料顯示「' + before + '」')
  if (before !== '無') {
    await clear(first).click()
    await first.getByText(/^已清除。大小要關閉 App 再重新打開後才會更新/).waitFor()
    await empty(first)
    await capture(first, 'cleared')
  } else {
    await empty(first)
  }
  assert.deepEqual(errors, [])
  console.log('5. 離線行程資料顯示無，清除按鈕停用')
} finally {
  await browser.close()
  await env.cleanup()
  await server.close()
}
