import assert from 'node:assert/strict'
import { collection, doc, getDocFromServer, getDocsFromServer, query, where } from 'firebase/firestore'
import { formatDate } from '../src/ui/date-label.ts'

export function dateField(page, label) {
  return page.getByRole('button', { name: new RegExp('^' + label + ' ') })
}

export async function chooseDate(page, label, date) {
  await dateField(page, label).click()
  const calendar = page.locator('.day-calendar')
  if (date) {
    const [year, month] = date.split('-').map(Number)
    const [shownYear, shownMonth] = (await calendar.locator('.day-calendar-heading strong').innerText()).match(/\d+/g).map(Number)
    const offset = 12 * (year - shownYear) + month - shownMonth
    const step = calendar.getByRole('button', { name: offset < 0 ? '上個月' : '下個月' })
    for (let i = 0; i < Math.abs(offset); i++) await step.click()
  }
  await calendar.getByRole('button', { name: date ? formatDate(date, true) : '未定', exact: true }).click()
}

export async function checkLayout(page, name) {
  const problems = await page.evaluate(() => {
    const containers = 'html,body,#root,.sheet,.trip-workspace,.trip-panel,.trip-panel-scroll,.trip-panel-footer,' +
      '.ui-sheet,.ui-sheet-surface,.photo-viewer,.photo-viewer-layout,.sheet-form,.place-form,.place-field-grid,' +
      '.trip-header,.day-tabs,.day-middle,.day-overview-row,.day-editor form,.day-calendar,.day-calendar-grid,.day-palette-colors,' +
      '.trip-list-page,.trip-import-success,.portrait-options,.account-actions,.list-topbar,.ui-menu,' +
      '.place-search,.route-results,.route-panel,.route-sketch,.route-options,.place-transport,.transport-row,' +
      '.location-input,.search-results,.location-confirm,.location-scroll,.location-actions,.search-failure,.coordinates-entry form,' +
      '.ticket-list,.ticket-top,.ticket-details,.ui-card-rows,.ui-card-rows > div,.ui-field-row,.place-lodging-dates,' +
      '.cloud-usage,.cloud-usage ul,.ui-sheet[data-hide-close] .ui-sheet-heading'
    const visible = [...document.querySelectorAll(containers)].filter(element => element.clientWidth > 0)
    const overflow = visible.filter(element => element.scrollWidth > element.clientWidth)
      .map(element => ({
        container: element.className, width: element.clientWidth, scroll: element.scrollWidth,
        children: [...element.children].map(child => [child.tagName, child.className, child.clientWidth, child.scrollWidth]),
      }))
    const measure = document.createElement('canvas').getContext('2d')
    for (const field of document.querySelectorAll('.place-form .ui-card-rows .ui-field-row')) {
      if (!field.clientWidth) continue
      for (const item of field.querySelectorAll('input, button, span, small, label, div')) {
        if (item.clientWidth && item.scrollWidth > item.clientWidth) overflow.push('Clipped field: ' + item.outerHTML)
        if (item.matches('input[type=time]')) {
          // Chromium clips its internal time editor without increasing the input's scrollWidth.
          const intrinsic = item.cloneNode()
          intrinsic.style.cssText = 'position:absolute;visibility:hidden;width:max-content;max-width:none'
          item.after(intrinsic)
          const required = intrinsic.offsetWidth
          intrinsic.remove()
          if (item.offsetWidth < required) overflow.push({ time: item.offsetWidth, required })
        } else if (item.matches('input[type=number]')) {
          const style = getComputedStyle(item)
          measure.font = style.fontSize + ' ' + style.fontFamily
          const required = measure.measureText(item.value || item.placeholder).width
          if (required > item.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)) {
            overflow.push({ minutes: item.clientWidth, required })
          }
        }
      }
    }
    for (const row of document.querySelectorAll('.date-time-row')) {
      const { left, right } = row.getBoundingClientRect()
      const input = row.querySelector('input').getBoundingClientRect()
      const clear = row.querySelector('button')?.getBoundingClientRect()
      if (input.left < left || input.right > right + .5 || !input.width) overflow.push('Date or time input does not fit its row')
      const overlaps = clear && input.right > clear.left + .5 && input.left < clear.right - .5 &&
        input.bottom > clear.top + .5 && input.top < clear.bottom - .5
      if (clear && (overlaps || clear.right > right + .5 || clear.width < 44 || clear.height < 44)) {
        overflow.push('Clear button overlaps its input or is too small')
      }
    }
    return overflow
  })
  assert.deepEqual(problems, [], name)
}

async function checkTop(locator, minimum = 87) {
  await locator.waitFor()
  assert.ok((await locator.boundingBox()).y >= minimum, `${locator} encroaches on the top clearance`)
}

async function checkBottom(locator, bottom = 844) {
  const box = await locator.boundingBox()
  assert.ok(Math.abs(box.y + box.height - bottom) < 1, `${locator} ends at ${box.y + box.height}`)
}

async function checkAuthWarning(page, origin, tripId, signIn, screenshot) {
  const message = '未收到 Google 登入結果，請重試，或點下方「換一種方式登入」。'
  const warn = page.locator('.ui-warning').filter({ hasText: message })
  const missingRedirect = async (path, value = 'sign-in') => {
    await page.evaluate(value => sessionStorage.setItem('travel-map:google-redirect', value), value)
    await page.goto(origin + path)
    await warn.waitFor()
    assert.equal(await warn.count(), 1)
  }
  const beforeGoogle = async name => assert.ok(await warn.evaluate((element, name) =>
    element.nextElementSibling?.textContent === name, name))
  await page.goto(origin)
  await page.getByRole('heading', { name: 'GuideMap', exact: true }).waitFor()
  await checkLayout(page, 'sign-in')
  await missingRedirect('/')
  await beforeGoogle('使用 Google 登入')
  await missingRedirect(`/join/${tripId}/${'a'.repeat(22)}`)
  await beforeGoogle('使用 Google 登入')
  await checkLayout(page, 'invitation')
  await signIn(true)
  await missingRedirect('/settings', 'fixture-owner')
  await beforeGoogle('改用 Google 帳號保存身分')
  await checkTop(page.locator('.page-topbar'))
  await checkLayout(page, 'account upgrade warning')
  await screenshot('account-upgrade-error')
  await signIn()
  await missingRedirect('/')
  assert.ok(await warn.evaluate(element => element.parentElement.querySelector('.list-topbar')?.compareDocumentPosition(element) === Node.DOCUMENT_POSITION_FOLLOWING))
  await missingRedirect(`/trips/${tripId}`)
  await page.locator('.trip-heading .ui-warning').waitFor()
  assert.ok(await warn.evaluate(element => element.previousElementSibling?.matches('.trip-header')))
  await page.getByRole('link', { name: /^行程設定 · / }).waitFor()
}

async function openSearch(page, button) {
  await page.waitForFunction(() => performance.getEntriesByType('resource').some(entry => /\/LocationPicker-[^/]+\.js$/.test(entry.name)))
  await page.evaluate(async () => {
    const module = performance.getEntriesByType('resource').find(entry => /\/LocationPicker-[^/]+\.js$/.test(entry.name))
    await import(module.name)
    document.addEventListener('click', () => {
      document.documentElement.dataset.focusAtClick = String(document.activeElement?.matches('.location-search-bar input'))
    }, { once: true })
  })
  await button('新增地點').click()
  assert.equal(await page.locator('html').getAttribute('data-focus-at-click'), 'true', 'Search must focus within the click')
}

async function simulateKeyboard(page) {
  await page.evaluate(() => {
    const viewport = Object.assign(new EventTarget(), { scale: 1, height: 844, offsetTop: 0 })
    Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true })
  })
}

async function checkKeyboard(page, field, topAction) {
  await field.evaluate(field => field.focus({ preventScroll: true }))
  await page.evaluate(() => {
    window.visualViewport.height = 500
    window.visualViewport.dispatchEvent(new Event('resize'))
  })
  await checkBottom(page.locator('.trip-panel'))
  await checkBottom(page.locator('.trip-panel-scroll'), 500)
  for (const locator of [field, topAction]) {
    if (!locator) continue
    const bounds = await locator.boundingBox()
    assert.ok(bounds.y >= 87 && bounds.y + bounds.height <= 500, `${locator} must be visible above the simulated keyboard`)
  }
  await page.evaluate(() => {
    window.visualViewport.height = 844
    window.visualViewport.dispatchEvent(new Event('resize'))
  })
}

async function checkPicker(page, context, button, screenshot) {
  const geo = Array.from({ length: 5 }, (_, index) => ({
    lat: String(47.8002 + .001 * index), lon: String(13.0462 - .001 * index),
    name: `星港示意展館 ${index + 1}`, display_name: ('虛構星港石徑、練習區、旅遊測試範圍、虛構路段、示意廣場 · ').repeat(4) + (index + 1),
    category: 'tourism', type: 'museum', osm_type: 'node', osm_id: index + 1,
  }))
  const requests = { photon: 0, search: 0, reverse: 0 }
  const viewboxes = []
  const headers = { 'access-control-allow-origin': '*' }
  await context.route('https://photon.komoot.io/api/**', route => {
    requests.photon++
    return route.fulfill({ headers, json: { features: geo.map(point => ({ geometry: { coordinates: [+point.lon, +point.lat] },
      properties: { name: point.name, osm_key: 'tourism' } })) } })
  })
  await context.route('**/nominatim/search?**', route => {
    requests.search++
    const params = new URL(route.request().url()).searchParams
    viewboxes.push(params.get('viewbox'))
    return route.fulfill({ headers, json: params.get('q') === 'No matching name' ? [] : geo })
  })
  await context.route('**/nominatim/reverse?**', route => {
    requests.reverse++
    return route.fulfill({ headers, json: geo[0] })
  })
  const search = page.getByRole('searchbox')
  const panel = page.locator('.trip-panel-scroll')
  const rows = page.locator('.search-results button')
  const scroll = () => panel.evaluate(element => element.scrollTop)
  const clearCache = () => page.evaluate(() => localStorage.removeItem('travel-map/geocoding'))
  const back = async (expected, expectedScroll, previousRequests) => {
    await button('返回搜尋').click()
    await rows.first().waitFor({ state: 'attached' })
    await page.waitForFunction(expected => document.querySelector('.trip-panel-scroll').scrollTop === expected, expectedScroll)
    assert.deepEqual(await rows.allTextContents(), expected)
    assert.equal(await search.evaluate(input => input === document.activeElement), false)
    // Allow the Photon debounce to elapse so a stray request cannot escape the count.
    await page.waitForTimeout(350)
    assert.deepEqual(requests, previousRequests)
  }
  await openSearch(page, button)
  await checkTop(page.locator('.location-search-bar'))
  await checkBottom(page.locator('.trip-panel'))
  await checkLayout(page, 'location input')
  await screenshot('location-input')
  await checkKeyboard(page, search, button('取消'))
  await search.fill('Stern')
  await rows.last().filter({ hasText: '沒看到？看完整搜尋結果' }).waitFor()
  const suggestions = await rows.allTextContents()
  await clearCache()
  const suggestionsScroll = await scroll()
  const suggestionCalls = { ...requests }
  await rows.first().click()
  await button('確認位置').waitFor()
  await back(suggestions, suggestionsScroll, suggestionCalls)

  await search.press('Enter')
  await page.locator('.location-confirm .result-select').nth(4).waitFor()
  const results = await rows.allTextContents()
  assert.equal(results.length, 5)
  const initialViewbox = viewboxes.at(-1)
  assert.ok(initialViewbox, 'The fixture map must provide a search bias')
  await screenshot('search-results')
  await rows.nth(3).click()
  const scroller = page.locator('.location-scroll')
  const resultScroll = await scroller.evaluate(el => el.scrollTop)
  const beforeAdjust = { ...requests }
  await button('確認位置').waitFor()
  await screenshot('location-confirm')
  await button('微調位置').click()
  await checkTop(page.locator('.adjust-map-help'))
  await checkBottom(page.locator('.trip-panel'))
  await checkLayout(page, 'adjust location')
  await screenshot('location-adjust')
  await button('取消').click()
  await button('確認位置').waitFor()
  assert.deepEqual(await rows.allTextContents(), results)
  assert.equal(await rows.nth(3).getAttribute('aria-pressed'), 'true')
  await page.waitForFunction(offset => document.querySelector('.location-scroll')?.scrollTop === offset, resultScroll)
  await clearCache()
  await back(suggestions, suggestionsScroll, beforeAdjust)
  await checkLayout(page, 'restored search')
  await screenshot('search-return')
  await search.press('Enter')
  await page.locator('.location-confirm .result-select').nth(4).waitFor()
  assert.equal(viewboxes.at(-1), initialViewbox, 'An explicit second search must use the original map bounds')
  assert.deepEqual(await rows.allTextContents(), results)
  await button('返回搜尋').click()

  await search.fill('No matching name')
  await search.press('Enter')
  await button('用地址建立').click()
  await search.fill('星港測試街 12')
  await search.press('Enter')
  await button('確認位置').waitFor()
  await clearCache()
  const beforeReturn = { ...requests }
  await button('返回搜尋').click()
  await search.waitFor()
  await page.waitForTimeout(350)
  assert.deepEqual(requests, beforeReturn)
  assert.equal(await search.inputValue(), '星港測試街 12')
  await button('取消').click()
  await button('取消').click()
}

export async function verifyFix2({ page, context, screenshot, origin, tripId, emptyId, width, seedPhotos, env, signIn }) {
  const button = name => page.getByRole('button', { name, exact: true })
  const heading = name => page.getByRole('heading', { name, exact: true })
  const mapReady = () => page.locator('.map[aria-busy=false]').waitFor()
  const openPlace = name => page.locator('.place-row').filter({ hasText: name }).click()
  const editPlace = page.getByRole('button', { name: /^編輯資訊/ })
  const fillDate = label => page.getByLabel(label, { exact: true })
  const clear = label => button('清除' + label)
  const go = path => page.goto(origin + path)
  const capture = width === 390
  const check = async (name, image) => {
    await checkLayout(page, `${width}px ${name}`)
    if (image) await screenshot(image)
  }
  const stored = async operation => {
    let result
    await env.withSecurityRulesDisabled(async context => { result = await operation(context.firestore()) })
    return result
  }
  const findStored = (collectionPath, field, value) => stored(async db => {
    const rows = await getDocsFromServer(query(collection(db, collectionPath), where(field, '==', value)))
    assert.equal(rows.size, 1, `Expected one stored ${collectionPath} record for ${value}`)
    return rows.docs[0].data()
  })
  const setFull = async () => {
    if (await page.locator('.trip-workspace').getAttribute('data-panel-height') === 'half') await page.locator('.panel-grip').click()
  }
  const close = () => button('取消').click()
  if (capture) await checkAuthWarning(page, origin, tripId, signIn, screenshot)
  else await signIn()

  await go('/')
  await heading('我的行程').waitFor()
  await page.getByRole('link', { name: /星港散步/ }).waitFor()
  await checkTop(page.locator('.list-topbar'))
  await check('trip list', 'trip-list')
  await page.locator('.list-topbar summary').click()
  await button('我有邀請碼').click()
  const invite = page.getByRole('dialog', { name: '我有邀請碼' })
  await invite.waitFor()
  await checkBottom(invite)
  await checkBottom(invite.locator('.ui-sheet-surface'))
  const inviteButton = await button('確認邀請').boundingBox()
  assert.ok(inviteButton.y + inviteButton.height <= 810)
  await check('invite sheet', 'invite-sheet')
  await button('關閉').click()

  const start = '出發日期', end = '回程日期'
  await button('新增行程').click()
  await chooseDate(page, start, '2027-04-30')
  await chooseDate(page, end, '2027-05-03')
  await check('new trip form', 'trip-create')
  await chooseDate(page, start, null)
  await chooseDate(page, end, null)
  assert.match(await dateField(page, start).innerText(), /未定/)
  assert.match(await dateField(page, end).innerText(), /未定/)
  if (capture) {
    const newName = '星港日期清除驗證'
    await fillDate('行程名稱').fill(newName)
    await button('建立').click()
    await page.waitForURL('**/trips/*')
    await page.locator('.trip-workspace').waitFor()
    await page.getByText(newName, { exact: true }).waitFor()
    const data = await findStored('trips', 'name', newName)
    assert.deepEqual([data.startDate, data.endDate], [null, null])
  } else {
    await close()
    assert.equal(await page.getByRole('dialog').count(), 0)
  }

  await go('/settings')
  await checkTop(page.locator('.page-topbar'))
  await page.getByRole('heading', { name: /^這台裝置上的資料/ }).waitFor()
  await check('account settings', 'account')
  await go(`/trips/${tripId}/settings`)
  await checkTop(page.locator('.page-topbar'))
  await check('trip settings')
  await page.getByRole('button', { name: /^準備離線/ }).click()
  await checkTop(page.locator('.offline-maps .page-topbar'))
  await check('offline maps')
  await button('關閉準備離線').click()
  await button('編輯').click()
  await heading('編輯行程').waitFor()
  await check('edit trip form')
  assert.match(await dateField(page, start).innerText(), /4\/30（五）/)
  await close()

  await go(`/trips/${tripId}`)
  await mapReady()
  if (capture) await simulateKeyboard(page)
  await checkTop(page.locator('.trip-header'))
  await checkBottom(page.locator('.trip-map'))
  await checkBottom(page.locator('.trip-panel'))
  const tripFooter = await page.locator('.trip-panel-scroll').boundingBox()
  assert.ok(tripFooter.y + tripFooter.height <= 810)
  await check('trip workspace', 'workspace')
  await button('編輯行程內容').click()
  await button('知道了').click()
  await setFull()
  const middle = page.locator('.day-middle-label')
  const overview = page.getByRole('dialog', { name: '每一天' })
  const openOverview = async () => {
    if (await middle.getAttribute('aria-pressed') === 'false') await middle.click()
    await middle.click()
    await overview.waitFor()
  }
  await openOverview()
  await button('＋ 新增一天').click()
  await fillDate('標題').fill('星港未排日期')
  await page.locator('.day-date-field').click()
  await check('day calendar')
  await check('new day form', 'day-create')
  await button('未定（之後再排）').click()
  assert.match(await page.locator('.day-date-field').innerText(), /未定/)
  if (capture) {
    await button('新增').click()
    await middle.filter({ hasText: '星港未排日期' }).waitFor()
    await page.locator('.trip-status-updates').waitFor({ state: 'detached' })
    const day = await findStored(`trips/${tripId}/days`, 'title', '星港未排日期')
    assert.equal(day.date, null)
  } else {
    await close()
    await button('放棄').click()
  }

  if (capture) await openOverview()
  for (const name of ['河岸', '散步備案']) {
    await overview.getByLabel(name + '的操作', { exact: true }).click()
    await overview.getByRole('button', { name: '編輯', exact: true }).click()
    await heading('編輯這天').waitFor()
    await check('edit day ' + name)
    await close()
  }
  await overview.getByRole('button', { name: '關閉' }).click()

  await button('全部').click()
  if (width === 320) await seedPhotos(page)
  await openPlace('流光書屋')
  await setFull()
  await check('place details')
  await page.getByRole('button', { name: /開啟照片 1/ }).click()
  const viewer = page.getByRole('dialog', { name: '照片全螢幕檢視' })
  await viewer.locator('img').waitFor()
  await checkTop(viewer.locator('.photo-viewer-header'))
  await checkBottom(viewer)
  const photoFooter = await viewer.locator('.photo-viewer-footer').boundingBox()
  assert.ok(photoFooter.y + photoFooter.height <= 810)
  await check('full-screen photo', 'photo')
  await button('關閉照片').click()
  await editPlace.click()
  await fillDate('停留').fill('')
  await fillDate('停留').blur()
  assert.ok(await fillDate('停留').evaluate(input => {
    const style = getComputedStyle(input)
    const measure = document.createElement('canvas').getContext('2d')
    measure.font = `${style.fontSize} ${style.fontFamily}`
    return measure.measureText(input.placeholder).width <= input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  }), 'The stay example must be fully visible')
  await check('ordinary place form', 'place-form')
  await fillDate('停留').fill('45')
  await fillDate('停留').blur()
  if (capture) {
    await checkKeyboard(page, fillDate('名稱'), button('儲存'))
    await checkKeyboard(page, fillDate('備註'))
  }
  await clear('抵達時間').click()
  assert.equal(await fillDate('抵達時間').inputValue(), '')
  if (capture) {
    await button('儲存').click()
    await editPlace.waitFor()
    await page.locator('.trip-status-updates').waitFor({ state: 'detached' })
    const data = await stored(async db => (await getDocFromServer(doc(db, 'trips', tripId, 'places', 'a'))).data())
    assert.equal(data.plannedTime, null)
  } else {
    await close()
    await button('放棄').click()
  }

  await button('返回地點清單').click()
  await button('浮光旅宿 入住').click()
  await editPlace.click()
  await check('lodging form', 'lodging-form')
  await chooseDate(page, '入住日期', null)
  assert.match(await dateField(page, '入住日期').innerText(), /未定/)
  assert.equal(await page.getByText(/起訖日每天顯示/).count(), 0)
  await chooseDate(page, '退房日期', null)
  if (capture) {
    await button('儲存').click()
    await editPlace.waitFor()
    await page.locator('.trip-status-updates').waitFor({ state: 'detached' })
    const data = await stored(async db => (await getDocFromServer(doc(db, 'trips', tripId, 'places', 'stay'))).data())
    assert.deepEqual([data.checkInDate, data.checkOutDate], [null, null])
  } else {
    await close()
    await button('放棄').click()
  }

  if (capture) {
    await button('返回地點清單').click()
    await checkPicker(page, context, button, screenshot)
    await button('完成').click()
    await go(`/trips/${emptyId}`)
    await mapReady()
    await button('編輯行程內容').waitFor()
    await openSearch(page, button)
    await page.locator('.trip-workspace[data-tool=search]').waitFor()
    await checkTop(page.locator('.location-search-bar'))
    await close()
    await go(`/trips/${tripId}?browser=1`)
    await page.locator('.install-hint').waitFor()
    assert.equal(await page.locator('html').evaluate(node => getComputedStyle(node).getPropertyValue('--top-clear').trim()), '0px')
    await check('Safari tab simulation')
  }
  console.log(`${width}px fix2 checks passed`)
}
