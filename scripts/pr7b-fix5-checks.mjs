import assert from 'node:assert/strict'
import { arrayRemove, deleteField, doc, getDocFromServer, updateDoc } from 'firebase/firestore'
import { checkLayout } from './pr7b-fix2-checks.mjs'

const exactButton = (page, name) => page.getByRole('button', { name, exact: true })

export async function verifyFix5Mobile({ page, origin, tripId, screenshot }) {
  const title = page.locator('summary').filter({ has: page.getByRole('heading', { name: '我的行程', exact: true }) })
  const setFont = size => page.evaluate(size => { document.documentElement.dataset.fontSize = size }, size)
  const button = name => exactButton(page, name)
  await page.goto(origin)
  await title.waitFor()
  for (const size of ['small', 'standard', 'large']) {
    await setFont(size)
    const icon = title.locator('svg')
    assert.equal(await icon.getAttribute('aria-hidden'), 'true')
    const text = await title.getByRole('heading').evaluate(heading => {
      const range = document.createRange()
      range.selectNode(heading.firstChild)
      const { y, height } = range.getBoundingClientRect()
      return { y, height }
    })
    const box = await icon.boundingBox()
    assert.equal(box.width, 18)
    assert.ok(Math.abs(box.y + box.height / 2 - text.y - text.height / 2) <= 1)
    await title.click()
    const menu = title.locator('..').locator('.ui-menu')
    await menu.getByRole('button', { name: '我有邀請碼' }).waitFor()
    assert.ok(Math.abs((await menu.boundingBox()).x - (await title.boundingBox()).x) < 1)
    await title.click()
    await menu.waitFor({ state: 'hidden' })
    if (size !== 'small') await screenshot(`title-${size}`)
  }

  await page.goto(`${origin}/trips/${tripId}`)
  await button('編輯行程內容').click()
  const openOverview = async () => {
    const middle = page.locator('.day-middle-label')
    if (await middle.getAttribute('aria-pressed') === 'false') await middle.click()
    await middle.click()
    await page.getByRole('dialog', { name: '每一天' }).waitFor()
  }
  const overview = page.getByRole('dialog', { name: '每一天' })
  const measure = async name => {
    const dialog = page.getByRole('dialog', { name })
    await dialog.waitFor()
    assert.equal(await dialog.getAttribute('data-hide-close'), 'true')
    assert.equal(await dialog.getByRole('button', { name: '關閉', exact: true }).count(), 0)
    return dialog.evaluate(element => {
      const surface = element.querySelector('.ui-sheet-surface')
      return surface.querySelector('h2').getBoundingClientRect().top - surface.getBoundingClientRect().top
    })
  }
  for (const size of ['standard', 'large']) {
    await setFont(size)
    await openOverview()
    await overview.locator('summary[aria-label="河岸的操作"]').click()
    await overview.getByRole('button', { name: '刪除', exact: true }).click()
    await page.getByText(/這天的 \d+ 個地點會移到候選/).waitFor()
    const deletion = await measure('刪除這天？')
    await checkLayout(page, `390px delete day ${size}`)
    await screenshot(`delete-day-${size}`)
    await page.getByRole('dialog', { name: '刪除這天？' }).getByRole('button', { name: '取消', exact: true }).click()

    if (!await overview.isVisible()) await openOverview()
    await overview.getByRole('button', { name: '＋ 新增一天' }).click()
    const editor = page.locator('.day-editor')
    await editor.getByLabel('標題', { exact: true }).fill('遠眺星港')
    await editor.locator('.day-date-field').click()
    await editor.getByRole('button', { name: /已排.*山城/ }).click()
    await editor.getByRole('button', { name: '新增', exact: true }).click()
    const conflict = await measure(/已排「山城」/)
    await button('重新選日期').click()
    await editor.getByRole('button', { name: '取消', exact: true }).click()
    const discard = await measure('要放棄未儲存的內容嗎？')
    await button('放棄').click()
    if (await overview.isVisible()) await overview.getByRole('button', { name: '關閉', exact: true }).click()
    const gaps = [deletion, conflict, discard]
    assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 1, `${size}: confirmation gaps ${gaps}`)
    console.log(`390px ${size} confirmation gaps (delete, date, discard): ${gaps.join(', ')}px`)
  }
  console.log('390px title icon and confirmation layout checks passed')
}

export async function verifyFix5Wide({ page, context, origin, tripId, landscape, screenshot }) {
  const headers = { 'access-control-allow-origin': '*' }
  const points = Array.from({ length: 18 }, (_, index) => ({ lat: String(47.8002 + index * .0001), lon: '13.0462',
    name: `星港示意展館 ${index + 1}`, 'name:zh-Hant': `星港示意展館 ${index + 1}`,
    display_name: `虛構星徑 ${index + 1} 號`, category: 'tourism', type: 'museum', osm_type: 'node', osm_id: index + 1,
    namedetails: { 'name:zh-Hant': `星港示意展館 ${index + 1}` },
  }))
  await context.route('**/nominatim/search?**', route => route.fulfill({ headers, json: points }))
  const workspace = page.locator('.trip-workspace')
  const button = name => exactButton(page, name)
  const positions = {}
  const check = async (name, controls) => {
    await Promise.all(controls.map(locator => locator.waitFor()))
    const panel = page.locator('.trip-panel')
    const scroll = panel.locator('.trip-panel-scroll')
    positions[name] = { panel: await panel.boundingBox(), scroll: await scroll.boundingBox(), controls: [] }
    for (const locator of controls) {
      const box = await locator.boundingBox()
      if (landscape) assert.ok(box.y >= 64, `${name}: ${locator} starts at ${box.y}px`)
      positions[name].controls.push(box)
    }
    if (landscape) await screenshot(name)
  }

  await page.goto(`${origin}/trips/${tripId}`)
  await page.locator('.map[aria-busy=false]').waitFor()
  const top = await workspace.evaluate(element => {
    const probe = document.createElement('div')
    probe.style.cssText = 'position:absolute;height:var(--content-top)'
    element.append(probe)
    const height = probe.offsetHeight
    probe.remove()
    const gradient = getComputedStyle(element, '::before')
    return { height, gradientHeight: gradient.height, layer: gradient.zIndex }
  })
  assert.equal(top.height, landscape ? 64 : 0)
  if (landscape) assert.deepEqual(top, { height: 64, gradientHeight: '24px', layer: '5' })

  const back = page.getByRole('link', { name: '返回我的行程' })
  await check('view', [back, button('編輯行程內容'), button('所有路線')])
  await button('編輯行程內容').click()
  if (await button('知道了').isVisible()) await button('知道了').click()
  const add = button('新增地點')
  const lastPlace = page.locator('.place-row').last()
  await lastPlace.scrollIntoViewIfNeeded()
  const last = await lastPlace.boundingBox()
  const footer = await add.boundingBox()
  assert.ok(last.y + last.height <= footer.y && footer.y + footer.height <= page.viewportSize().height)
  await page.locator('.trip-panel-scroll').evaluate(element => { element.scrollTop = 0 })
  await check('edit', [back, button('完成'), add])

  await add.click()
  const input = page.getByRole('searchbox')
  const search = workspace.locator('.place-search').filter({ has: input })
  await input.waitFor()
  await check('search', [input, search.getByRole('button', { name: '取消', exact: true })])
  await input.fill('星港示意展館')
  await input.press('Enter')
  await button('看全部').waitFor()
  const results = page.locator('.location-scroll')
  const lastResult = results.locator('.result-select').last()
  await lastResult.scrollIntoViewIfNeeded()
  const resultBox = await lastResult.boundingBox()
  const resultsBox = await results.boundingBox()
  assert.ok(resultBox.y + resultBox.height <= resultsBox.y + resultsBox.height + 1)
  await results.evaluate(element => { element.scrollTop = 0 })
  const confirm = button('確認位置')
  await check('results', [button('返回搜尋'), button('看全部'), confirm])

  await button('微調位置').click()
  await check('adjust', [page.locator('.adjust-sidebar-help'), button('取消'), button('完成')])
  await button('取消').click()
  await confirm.click()
  const form = page.locator('.place-form')
  await form.getByLabel('名稱', { exact: true }).waitFor()
  await check('place-form', [exactButton(form, '取消'), exactButton(form, '新增')])
  await exactButton(form, '取消').click()

  await page.locator('.place-row').filter({ hasText: '流光書屋' }).click()
  await page.locator('.transport-open').filter({ hasText: '雲岬展館' }).click()
  await button('手動描線').click()
  await check('sketch', [page.locator('.sketch-top button').first(), page.locator('.sketch-top button').last()])
  if (landscape) console.log('1194px iPad landscape positions', JSON.stringify(positions))
  return positions
}

export async function verifyFix5Invite({ page, context, origin, tripId, archiveId, inviteCodes, env, signIn, guest, anonymous, screenshot, iphone }) {
  const url = (id, code) => `${origin}/join/${id}/${code}`
  const active = url(tripId, inviteCodes.active)
  const member = page.getByRole('heading', { name: '你已經是這個行程的成員', exact: true })
  const status = page.getByRole('status').filter({ hasText: '正在確認行程資料…' })
  const join = exactButton(page, '加入行程')
  const joined = page.getByRole('heading', { name: '已加入行程', exact: true })
  const warning = page.locator('.write-notices')
  const writes = []
  const isWrite = /\/google\.firestore\.v1\.Firestore\/Write\/channel|:commit\b/
  const listen = /\/google\.firestore\.v1\.Firestore\/Listen\/channel/
  const record = request => {
    if (page.url().startsWith(`${origin}/join/`) && isWrite.test(request.url())) writes.push(request)
  }
  context.on('request', record)
  const checkMember = async id => {
    await member.waitFor()
    assert.equal(await join.count(), 0)
    assert.equal(await page.getByText('只用邀請碼加入', { exact: true }).count(), 0)
    assert.equal(await page.getByRole('link', { name: '開啟行程' }).getAttribute('href'), `/trips/${id}`)
    assert.equal(await warning.count(), 0)
  }
  const checkInvite = (id, code, expected = true) => env.withSecurityRulesDisabled(async ctx => {
    const invitation = await getDocFromServer(doc(ctx.firestore(), `trips/${id}/invites/${code}`))
    assert.equal(invitation.exists(), expected)
  })
  await page.goto(active)
  await page.getByRole('button', { name: '使用 Google 登入', exact: true }).waitFor()
  assert.equal(await status.count(), 0)
  assert.equal(await page.getByRole('heading', { name: '只用邀請碼加入' }).count(), Number(iphone))

  await signIn(page, iphone ? guest : undefined)
  await page.goto(active)
  await checkMember(tripId)
  assert.equal(writes.length, 0)
  await checkInvite(tripId, inviteCodes.active)
  await screenshot('already-member')
  await page.getByRole('link', { name: '開啟行程' }).click()
  await page.locator('.trip-workspace').waitFor()

  await page.goto(url(archiveId, inviteCodes.archived))
  await checkMember(archiveId)
  assert.equal(writes.length, 0)
  await checkInvite(archiveId, inviteCodes.archived)
  await page.getByRole('link', { name: '開啟行程' }).click()
  await page.locator('.trip-workspace').waitFor()

  if (iphone) {
    await context.addInitScript(() => {
      if (new URL(location.href).searchParams.has('offline')) Object.defineProperty(navigator, 'onLine', { value: false })
    })
    let resume
    let listening
    const pauseListen = () => { listening = new Promise(resolve => { resume = resolve }) }
    await context.route(listen, async route => { await listening; await route.continue() })
    pauseListen()
    await page.goto(active + '?offline=1')
    await checkMember(tripId)
    await checkInvite(tripId, inviteCodes.active)
    assert.equal(writes.length, 0)
    await page.getByRole('link', { name: '開啟行程' }).click()
    await page.locator('.trip-workspace').waitFor()
    await page.goto(origin + '/pr7b-fixture')
    resume()

    await env.withSecurityRulesDisabled(async ctx => {
      const uid = guest.localId
      await updateDoc(doc(ctx.firestore(), `trips/${tripId}`), {
        memberUids: arrayRemove(uid), [`memberNames.${uid}`]: deleteField(), [`memberAuth.${uid}`]: deleteField(),
        [`memberLastSeen.${uid}`]: deleteField(),
      })
    })
    pauseListen()
    await context.addInitScript(() => {
      window.sawMembership = false
      new MutationObserver(() => {
        if (document.body?.textContent.includes('你已經是這個行程的成員')) window.sawMembership = true
      }).observe(document, { childList: true, subtree: true, characterData: true })
    })
    await page.goto(active)
    await status.waitFor()
    await screenshot('checking-membership')
    assert.equal(await join.count(), 0)
    resume()
    await join.waitFor()
    assert.equal(await page.evaluate(() => window.sawMembership), false)
    assert.equal(await warning.count(), 0)
    assert.equal(writes.length, 0)
    await checkInvite(tripId, inviteCodes.active)

    await signIn(page, await anonymous())
    pauseListen()
    await page.goto(url(tripId, inviteCodes.newcomer))
    await status.waitFor()
    resume()
    await join.waitFor()
    assert.equal(writes.length, 0)
    await page.getByLabel('顯示名稱').fill('虛構新旅伴')
    await page.getByRole('checkbox').check()
    let releaseWrite
    const allowWrite = new Promise(resolve => { releaseWrite = resolve })
    await context.route(isWrite, async route => { await allowWrite; await route.continue() })
    await join.click()
    assert.equal(await join.isDisabled(), true)
    assert.equal(await member.count(), 0)
    releaseWrite()
    await joined.waitFor()
    assert.equal(await page.evaluate(() => window.sawMembership), false)
    assert.equal(await warning.count(), 0)
    assert.equal(writes.filter(request => /(?:%22|")writes(?:%22|")/.test(request.postData() ?? '')).length, 1)
    await checkInvite(tripId, inviteCodes.newcomer, false)
    await context.unroute(isWrite)
    await context.unroute(listen)
  }
  context.off('request', record)
  console.log(`${iphone ? '390px iPhone' : '1280px desktop'} invitation checks passed`)
}
