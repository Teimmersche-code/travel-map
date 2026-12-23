import assert from 'node:assert/strict'
import { collection, getDocsFromServer } from 'firebase/firestore'
import { checkLayout } from './pr7b-fix2-checks.mjs'

export async function verifyFix4B({ page, context, origin, tripId, screenshot, swipe, env, longId }) {
  const width = page.viewportSize().width
  const cdp = width < 900 ? await context.newCDPSession(page) : undefined
  const button = name => page.getByRole('button', { name, exact: true })
  const setFont = size => page.evaluate(size => { document.documentElement.dataset.fontSize = size }, size)
  const capture = async (name, widths = [390]) => {
    await checkLayout(page, `${width}px ${name}`)
    if (widths.includes(width)) await screenshot(name)
  }
  const overview = page.locator('.day-overview')
  const middle = page.locator('.day-middle-label')
  const row = name => overview.locator('.day-overview-select').filter({ hasText: name })
  const openOverview = async () => {
    if (await middle.getAttribute('aria-pressed') === 'false') await middle.click()
    await middle.click()
    await overview.waitFor()
  }
  const select = async name => {
    await row(name).click()
    await overview.waitFor({ state: 'detached' })
    await middle.filter({ hasText: name }).waitFor()
  }
  const place = name => page.locator('.place-row').filter({ hasText: name })
  await page.goto(origin + '/trips/' + tripId)
  await page.locator('.map[aria-busy=false]').waitFor()
  await button('編輯行程內容').click()
  if (await button('知道了').isVisible()) await button('知道了').click()
  if (width < 900) await page.locator('.panel-grip').click()
  await place('流光書屋').click()
  await page.locator('.place-transport .transport-open').waitFor()
  await page.getByRole('button', { name: /^編輯資訊/ }).click()
  const time = page.getByLabel('抵達時間', { exact: true })
  assert.equal(await time.inputValue(), '09:30')
  for (const empty of [false, true]) {
    if (empty) await button('清除抵達時間').click()
    assert.equal(await time.inputValue(), empty ? '' : '09:30')
    for (const size of ['standard', 'large']) {
      await setFont(size)
      const timing = page.locator('.place-timing')
      await timing.evaluate(node => node.scrollIntoView({ block: 'center' }))
      await checkLayout(page, `${width}px place fields ${size} empty=${empty}`)
      const columns = await timing.locator('.ui-field-row').evaluateAll(fields => fields.map(field => {
        const label = field.firstElementChild.getBoundingClientRect()
        const value = field.querySelector('input').getBoundingClientRect()
        const unit = field.querySelector('small,button')?.getBoundingClientRect()
        return { top: label.top, stacked: label.bottom <= value.top,
          fits: !unit || (unit.left >= value.right && unit.top < value.bottom && unit.bottom > value.top) }
      }))
      assert.equal(columns[0].top, columns[1].top)
      assert.ok(columns.every(column => column.stacked && column.fits))
      if ([320, 390].includes(width)) await screenshot('place-fields', '-' + size + (empty ? '-empty' : ''))
      await button('住宿').click()
      await page.locator('.place-lodging-dates').waitFor()
      await checkLayout(page, `${width}px lodging ${size}`)
      await button('景點').click()
    }
  }
  await setFont('standard')
  await button('取消').click()
  await button('放棄').click()
  console.log(`${width}px A-1 passed`)
  await button('返回地點清單').click()
  await place('小星咖啡').click()
  if (cdp) await page.locator('.panel-grip').click()
  for (const mode of ['edit', 'view']) {
    if (mode === 'view') await button('完成').click()
    await page.getByRole('heading', { name: '小星咖啡' }).waitFor()
    assert.equal(await page.locator('.place-transport').count(), 0)
    assert.ok(await page.locator('.place-detail-actions .ui-primary').isVisible())
    await capture('no-transport-' + mode)
  }
  await button('返回地點清單').click()
  await place('雲岬展館').click()
  await page.locator('.place-transport').getByText('流光書屋', { exact: false }).waitFor()
  await button('返回地點清單').click()
  assert.equal(await page.locator('.place-groups[data-editable]').count(), 0)
  await button('編輯行程內容').click()
  await middle.click()
  if (cdp) {
    const handle = button('拖曳排序 流光書屋')
    const next = button('拖曳排序 雲岬展館')
    await next.scrollIntoViewIfNeeded()
    const box = await handle.boundingBox()
    const dest = await next.boundingBox()
    const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: y === undefined ? [] : [{ x: box.x + box.width / 2, y }],
    })
    await touch('touchStart', box.y + 22)
    await page.locator('body.sorting-places').waitFor()
    if (width === 390 || width === 820) await page.waitForTimeout(1000)
    assert.equal(await page.evaluate(() => window.getSelection().toString()), '')
    assert.equal(await page.locator('.trip-header').evaluate(node => getComputedStyle(node).userSelect), 'none')
    await touch('touchMove', dest.y + 22)
    await touch('touchEnd')
    await page.locator('body.sorting-places').waitFor({ state: 'detached' })
    assert.notEqual(await page.locator('.trip-header').evaluate(node => getComputedStyle(node).userSelect), 'none')
    await place('流光書屋').locator('.place-number').filter({ hasText: '2' }).waitFor()
    await swipe(cdp, dest.x + 22, dest.y + 22, box.y + 22)
    await place('流光書屋').locator('.place-number').filter({ hasText: '1' }).waitFor()
  }
  await openOverview()
  assert.equal(await overview.locator('.day-overview-row').count(), 4)
  for (const [name, position] of [['河岸', 'first'], ['山城', 'middle'], ['散步備案', 'last']]) {
    if (position !== 'first') {
      await select(name)
      await openOverview()
    }
    const selected = overview.locator('.day-overview-row[data-selected]')
    assert.match(await selected.innerText(), new RegExp(name))
    assert.ok(await selected.evaluate(node => {
      const card = node.parentElement
      return node.offsetWidth === card.clientWidth && getComputedStyle(card).overflow === 'hidden'
    }))
    await capture('overview-' + position)
  }
  if (cdp) {
    const box = await row('河岸').boundingBox()
    const x = box.x + 55, y = box.y + 20
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    assert.equal(await overview.locator('[data-pressed]').count(), 0)
    await overview.locator('[data-pressed]').waitFor()
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + 28 }] })
    await overview.locator('[data-dragging]').waitFor()
    assert.equal(await overview.locator('[data-pressed]').count(), 0)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    assert.ok(await overview.isVisible())
    await swipe(cdp, x, y, y + 90)
    await overview.waitFor({ state: 'detached' })
    await openOverview()
  }
  await select('空白的一天')
  await page.getByText('這天還沒有地點', { exact: true }).waitFor()
  await page.locator('.trip-marker').first().waitFor({ state: 'detached' })
  await page.locator('.map[aria-busy=false]').waitFor()
  assert.equal(await page.locator('.map[data-compact-markers]').count(), 0, 'Empty day should stay at city scale')
  await capture('empty-day')
  await openOverview()
  const editor = page.locator('.day-editor')
  const chooseOccupied = async title => {
    await editor.locator('.day-date-field').click()
    await editor.getByRole('button', { name: new RegExp('已排.*' + title) }).click()
    await editor.getByText(/已排「.*儲存後/).waitFor()
  }
  const savedDates = async () => {
    let dates
    await env.withSecurityRulesDisabled(async ctx => {
      const days = await getDocsFromServer(collection(ctx.firestore(), 'trips', tripId, 'days'))
      dates = Object.fromEntries(days.docs.map(day => [day.get('title'), day.get('date')]))
    })
    return dates
  }
  const before = await savedDates()
  await button('＋ 新增一天').click()
  await editor.getByLabel('標題', { exact: true }).fill('遠眺星港')
  await chooseOccupied('山城')
  await button('新增').click()
  const confirmation = page.locator('.ui-sheet[data-hide-close]')
  await confirmation.getByText('5/1（六）已排「山城」').waitFor()
  await confirmation.getByText('「山城」會改為未定').waitFor()
  await capture('conflict-add')
  await button('重新選日期').click()
  await editor.locator('.day-calendar').waitFor()
  assert.deepEqual(await savedDates(), before)
  if (width === 390) {
    await editor.locator('.day-date-field').click()
    await button('新增').click()
    await button('改為未定並儲存').click()
    await middle.filter({ hasText: '遠眺星港' }).waitFor()
    await page.locator('.trip-status-updates').waitFor({ state: 'detached' })
    assert.deepEqual(await savedDates(), { ...before, 山城: null, 遠眺星港: '2027-05-01' })
    await openOverview()
  } else {
    await button('取消').click()
    await button('放棄').click()
  }
  await overview.getByLabel('河岸的操作').click()
  await button('編輯').click()
  await editor.locator('.day-date-field').click()
  await button('下個月').click()
  await editor.getByRole('button', { name: /已排.*散步備案/ }).click()
  await button('儲存').click()
  await confirmation.getByText('兩天互換日期：「散步備案」改為 4/30（五）').waitFor()
  await capture('conflict-edit')
  if (width === 390) {
    await button('互換並儲存').click()
    await row('河岸').filter({ hasText: '5/2' }).waitFor()
    await page.locator('.trip-status-updates').waitFor({ state: 'detached' })
    assert.deepEqual(await savedDates(), { ...before, 山城: null, 遠眺星港: '2027-05-01', 河岸: '2027-05-02', 散步備案: '2027-04-30' })
  } else {
    await button('重新選日期').click()
    await editor.locator('.day-calendar').waitFor()
    assert.deepEqual(await savedDates(), before)
    await button('取消').click()
    await button('放棄').click()
  }
  for (const [id, end] of [[longId + '-wide', '12/31（日）'], [longId, '1/31（一）']]) {
    await page.goto(origin + '/trips/' + id)
    await page.locator('.map[aria-busy=false]').waitFor()
    for (const size of ['standard', 'large']) {
      await setFont(size)
      const date = page.locator('.is-editing .trip-date')
      assert.equal(await date.innerText(), '12/18（六）～ ' + end)
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const text = await date.boundingBox()
      const action = await button('完成').boundingBox()
      assert.ok(text.x + text.width <= action.x + 1 && action.width >= 44 && action.height >= 44)
      const font = await date.evaluate(node => {
        const line = node.parentElement
        const elements = [line, ...line.children]
        const style = getComputedStyle(node)
        if (line.scrollWidth > line.clientWidth || style.whiteSpace !== 'nowrap' ||
            elements.some(el => getComputedStyle(el).transform !== 'none' || getComputedStyle(el).fontSize !== style.fontSize)) {
          throw Error('Editing date must fit on one untransformed line with a uniform font')
        }
        return parseFloat(style.fontSize)
      })
      assert.ok(font >= 12)
      if (width === 390) assert.equal(font, size === 'standard' ? 13 : 15)
      console.log(width, size, end, font)
      await capture('cross-year-' + size, id === longId ? [320, 390] : [])
    }
  }
  await setFont('standard')
  await button('完成').click()
  assert.match(await page.locator('.trip-date').innerText(), /^2027 年 .*2028 年 /)
  await openOverview()
  assert.equal(await overview.locator('.day-overview-row').count(), 17)
  if (cdp) {
    const list = overview.locator('.ui-sheet-content')
    // All 17 rows fit on the portrait iPad. Test the short-list gesture there before rotating.
    if (width === 820) {
      if (await list.evaluate(node => node.scrollHeight <= node.clientHeight)) {
        const box = await list.boundingBox()
        await swipe(cdp, box.x + 62, box.y + 150, box.y + 240)
        await overview.waitFor({ state: 'detached' })
        await openOverview()
      }
      await page.setViewportSize({ width: 1180, height: 820 })
    }
    assert.ok(await list.evaluate(node => node.scrollHeight > node.clientHeight))
    const bounds = await list.boundingBox()
    const x = bounds.x + 62, y = bounds.y + 150
    await swipe(cdp, x, y, y - 100)
    await page.waitForFunction(() => document.querySelector('.day-overview .ui-sheet-content')?.scrollTop > 0)
    assert.ok(await overview.isVisible())
    await list.evaluate(node => { node.scrollTop = 64 })
    await swipe(cdp, x, y, y + 140)
    await page.waitForFunction(() => document.querySelector('.day-overview .ui-sheet-content')?.scrollTop === 0)
    await swipe(cdp, x, y, y + 30)
    assert.ok(await overview.isVisible())
    await swipe(cdp, x, y, y + 115)
    await overview.waitFor({ state: 'detached' })
  }
  console.log(`${width}px fix4 B passed`)
}
