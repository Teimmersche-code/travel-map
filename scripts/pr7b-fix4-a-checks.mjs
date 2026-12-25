import assert from 'node:assert/strict'
import { checkLayout, chooseDate, dateField } from './pr7b-fix2-checks.mjs'

const waitingText = '還在等伺服器回應，請確認網路連線。網路恢復後會自動完成。'

async function singleLine(locator) {
  assert.ok(await locator.evaluate(element => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const lines = new Set(Array.from(range.getClientRects(), box => Math.round(box.top)))
    return lines.size === 1 && element.scrollWidth <= element.clientWidth
  }), `Text must fit on one line: ${await locator.innerText()}`)
}

async function centeredMenu(summary) {
  await summary.waitFor()
  const outer = await summary.boundingBox()
  const icon = await summary.locator('.ui-icon').boundingBox()
  assert.ok(outer && icon && Math.abs(outer.x + outer.width / 2 - icon.x - icon.width / 2) < 1)
  assert.ok(Math.abs(outer.y + outer.height / 2 - icon.y - icon.height / 2) < 1)
}

export async function verifyFix4A({ page, context, origin, tripId, archiveId, screenshot, seedPhotos }) {
  const width = page.viewportSize().width
  const button = name => page.getByRole('button', { name, exact: true })
  const go = path => page.goto(origin + path)
  const settings = path => go(`/trips/${path}/settings`)
  const calendar = page.locator('.day-calendar')
  const capture = async (name, widths = [390]) => {
    await checkLayout(page, `${width}px ${name}`)
    if (widths.includes(width)) await screenshot(name)
  }
  const group = title => page.locator('.ui-group').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
  const discard = async () => {
    await button('取消').click()
    await button('放棄').click()
  }
  const setFull = async () => {
    if (width < 900 && await page.locator('.trip-workspace').getAttribute('data-panel-height') === 'half') {
      await page.locator('.panel-grip').click()
    }
  }

  await go('/')
  await page.locator('.list-topbar summary').waitFor()
  assert.equal(await page.locator('meta[name=color-scheme]').getAttribute('content'), 'light')
  assert.equal(await page.locator('html').evaluate(element => getComputedStyle(element).colorScheme), 'light')
  await button('新增行程').click()
  await chooseDate(page, '出發日期', '2027-04-30')
  await dateField(page, '回程日期').click()
  assert.equal(await calendar.count(), 1)
  assert.equal(await calendar.locator('[data-trip-date]').count(), 0)
  assert.ok(await calendar.getByRole('button', { name: '2027 年 4/29（四）' }).isDisabled())
  await capture('trip-calendar-open')
  await calendar.getByRole('button', { name: '未定', exact: true }).click()
  assert.match(await dateField(page, '出發日期').innerText(), /4\/30（五）/)
  assert.match(await dateField(page, '回程日期').innerText(), /未定/)
  await capture('trip-calendar-closed')
  await button('取消').click()
  const confirmation = page.getByRole('dialog', { name: '要放棄未儲存的內容嗎？' })
  await confirmation.waitFor()
  await confirmation.locator('.ui-sheet-heading .ui-top-bar').evaluate(element => {
    if (parseFloat(getComputedStyle(element).paddingBlockStart) < 10 || parseFloat(getComputedStyle(element).paddingBlockEnd) < 10) {
      throw new Error('Discard title needs padding on both sides')
    }
  })
  await capture('discard')
  await button('放棄').click()

  for (const id of [tripId, archiveId]) {
    await settings(id)
    const offline = group('離線')
    const data = group('資料')
    await data.getByRole('button', { name: /^匯出行程/ }).waitFor()
    assert.equal(await page.getByLabel('編輯個人資料').count(), 0)
    if (id === archiveId) await data.getByRole('button', { name: '釋放照片空間', exact: true }).waitFor()
    assert.equal(await data.getByRole('heading', { name: '照片空間' }).count(), 0)
    assert.equal(await data.getByRole('button', { name: '釋放照片空間', exact: true }).count(), id === archiveId ? 1 : 0)
    const prepare = offline.getByRole('button', { name: /^準備離線/ })
    const left = (await prepare.boundingBox()).x
    assert.ok(Math.abs(left - (await page.locator('.settings-sheet .inline-item strong').boundingBox()).x) < 1)
    assert.equal(await prepare.evaluate(element => getComputedStyle(element).paddingInlineStart), '0px')
    await data.evaluate(element => element.scrollIntoView({ block: 'center' }))
    await capture(id === archiveId ? 'settings-archived' : 'settings-active')
    if (id === tripId) {
      await centeredMenu(page.getByLabel(/^成員 .* 操作$/))
      await centeredMenu(page.getByLabel('邀請操作'))
      if (width === 390) {
        await prepare.click()
        await page.getByLabel('星港測試地圖操作').click()
        await button('移出行程').click()
        await page.getByRole('button', { name: /^加入並下載/ }).click()
        await page.getByRole('heading', { name: '這個行程的地圖 1/10' }).waitFor()
        await button('關閉準備離線').click()
      }
    }
  }

  await go('/settings')
  await page.getByRole('heading', { name: /^這台裝置上的資料/ }).waitFor()
  const usage = group('雲端用量')
  await usage.getByRole('button', { name: '計算', exact: true }).click()
  await usage.locator('summary').click()
  await usage.getByRole('button', { name: '重新計算', exact: true }).waitFor()
  await page.getByRole('button', { name: /^清除離線行程資料/ }).waitFor()
  await page.locator('.storage-usage-row').first().getByText('這台裝置打開過的行程與照片').waitFor()
  await usage.evaluate(element => element.scrollIntoView({ block: 'center' }))
  const edges = await usage.evaluate(element => {
    const left = node => node.getBoundingClientRect().left + parseFloat(getComputedStyle(node).paddingInlineStart)
    return ['summary', 'li', 'button'].map(selector => left(element.querySelector(selector)))
  })
  assert.ok(Math.max(...edges) - Math.min(...edges) < 1)
  await capture('cloud-usage')
  if (width === 390) {
    await page.getByLabel('編輯個人資料').click()
    const editor = page.getByRole('dialog', { name: '編輯個人資料' })
    await editor.getByRole('textbox', { name: '顯示名稱' }).fill('星港測試旅人')
    const release = Promise.withResolvers()
    const writeChannel = '**/google.firestore.v1.Firestore/Write/channel**'
    const holdWrite = async route => {
      if (route.request().method() !== 'POST') return route.continue()
      await release.promise
      await route.continue()
    }
    await context.route(writeChannel, holdWrite)
    const save = editor.getByRole('button', { name: '儲存', exact: true })
    try {
      await Promise.all([
        page.waitForRequest(request => request.method() === 'POST' && request.url().includes('.Firestore/Write/channel')),
        save.click(),
      ])
      assert.equal(await editor.getByText(waitingText).count(), 0)
      assert.ok(await save.isDisabled())
      await editor.getByText(waitingText).waitFor({ timeout: 22_000 })
      assert.ok(await save.isDisabled())
      await capture('server-wait')
    } finally {
      release.resolve()
      await context.unroute(writeChannel, holdWrite)
    }
    await editor.waitFor({ state: 'detached' })
    assert.equal(await page.getByText(waitingText).count(), 0)
  }

  await go(`/trips/${tripId}`)
  await page.locator('.map[aria-busy=false]').waitFor()
  await button('編輯行程內容').click()
  if (await button('知道了').isVisible()) await button('知道了').click()
  await setFull()
  const middle = page.locator('.day-middle-label')
  if (await middle.getAttribute('aria-pressed') === 'false') await middle.click()
  await middle.click()
  const overview = page.getByRole('dialog', { name: '每一天' })
  await centeredMenu(overview.getByLabel('河岸的操作'))
  await overview.getByRole('button', { name: '關閉' }).click()
  await button('全部').click()

  await seedPhotos(page)
  await page.locator('.place-row').filter({ hasText: '流光書屋' }).click()
  await setFull()
  await page.getByRole('button', { name: /^開啟照片 1/ }).click()
  await centeredMenu(page.getByLabel('照片操作'))
  await button('關閉照片').click()
  const edit = page.getByRole('button', { name: /^編輯資訊/ })
  await edit.click()
  assert.equal(await page.getByLabel('抵達時間', { exact: true }).getAttribute('type'), 'time')
  const fontSize = label => label.evaluate(node => getComputedStyle(node).fontSize)
  assert.equal(await fontSize(page.locator('.date-time-field > label')), await fontSize(page.locator('.place-timing label > span:first-child')))
  await capture('place-fields')
  await button('取消').click()
  await page.locator('.transport-open').filter({ hasText: '雲岬展館' }).click()
  await button('手動描線').click()
  await page.locator('.route-sketch').getByRole('button', { name: '完成', exact: true }).click()
  const manual = page.getByRole('dialog', { name: '新增手動方案' })
  await singleLine(manual.locator('label > span'))
  await capture('manual-option', [390, 1280])
  await button('返回描線').click()
  await page.locator('.sketch-top').getByRole('button', { name: '取消', exact: true }).click()
  await button('返回地點詳情').click()
  await button('返回地點清單').click()

  await button('新增地點').click()
  await page.getByText('改用座標輸入', { exact: true }).click()
  for (const label of await page.locator('.coordinates-entry label > span').all()) await singleLine(label)
  await capture('coordinates', [390, 1280])
  await button('取消').click()
  await button('浮光旅宿 入住').click()
  await edit.click()
  await page.evaluate(() => { document.documentElement.dataset.fontSize = 'large' })
  await chooseDate(page, '退房日期', null)
  assert.match(await dateField(page, '退房日期').innerText(), /未定/)
  assert.match(await dateField(page, '入住日期').innerText(), /4\/30（五）/)
  const lodging = page.locator('.place-lodging-dates')
  const [checkIn, checkOut] = await lodging.getByRole('button').all()
  const first = await checkIn.boundingBox()
  const second = await checkOut.boundingBox()
  assert.equal(first.y, second.y)
  assert.ok(second.x > first.x + first.width - 1)
  for (const control of [checkIn, checkOut]) {
    const label = control.locator(':scope > span').first()
    const date = control.locator(':scope > span').last()
    await singleLine(label)
    assert.ok((await label.boundingBox()).y < (await date.boundingBox()).y)
    assert.ok(await date.evaluate(element => getComputedStyle(element).whiteSpace === 'nowrap' && element.scrollWidth <= element.clientWidth))
  }
  await lodging.evaluate(element => element.scrollIntoView({ block: 'center' }))
  await capture('lodging-closed-large', [320, 390])
  await dateField(page, '入住日期').click()
  await dateField(page, '退房日期').click()
  assert.equal(await calendar.count(), 1)
  assert.equal(await calendar.locator('.day-calendar-heading strong').innerText(), '2027 年 4 月')
  assert.equal(await calendar.locator('[data-trip-date]').count(), 1)
  assert.ok(await calendar.getByRole('button', { name: '2027 年 4/29（四）' }).isDisabled())
  const grid = await lodging.boundingBox()
  const expanded = await calendar.boundingBox()
  assert.equal(grid.width, expanded.width)
  assert.ok(expanded.y >= second.y + second.height)
  await calendar.evaluate(element => element.scrollIntoView({ block: 'center' }))
  await capture('lodging-calendar-large', [320, 390])
  await calendar.getByRole('button', { name: '下個月' }).click()
  assert.equal(await calendar.locator('[data-trip-date]').count(), 3)
  await discard()
  console.log(`${width}px fix4 A checks passed`)
}
