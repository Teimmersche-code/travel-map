import assert from 'node:assert/strict'
import { doc, getDocFromServer, Timestamp, writeBatch } from 'firebase/firestore'
import { checkLayout } from './pr7b-fix2-checks.mjs'

export async function verifyFix4D({ page, origin, tripId, screenshot, env, signIn, guest, uid }) {
  const { width } = page.viewportSize()
  const phone = width < 900
  const go = path => page.goto(origin + path)
  const button = name => page.getByRole('button', { name, exact: true })
  const check = async (name, widths = [390]) => {
    await checkLayout(page, width + 'px ' + name)
    if (widths.includes(width)) await screenshot(name)
  }
  const menu = page.locator('.list-topbar summary')
  const popup = page.locator('.list-topbar .ui-menu')
  const footer = page.locator('.trip-list-footer')
  const heading = name => page.getByRole('heading', { name, exact: true })

  const inviteTrip = tripId + '-invite-' + width
  const code = 'FixtureInviteCode00001'
  await env.withSecurityRulesDisabled(async admin => {
    const db = admin.firestore()
    const source = (await getDocFromServer(doc(db, 'trips', tripId))).data()
    const now = Timestamp.now()
    const batch = writeBatch(db)
    batch.set(doc(db, 'trips', inviteTrip), { ...source, ownerUid: guest.localId,
      memberUids: [guest.localId], memberNames: { [guest.localId]: '雲港旅人' }, memberAuth: { [guest.localId]: 'code' },
      memberAvatars: { [guest.localId]: 'p07' }, memberLastSeen: { [guest.localId]: now } })
    batch.set(doc(db, 'trips', inviteTrip, 'invites', code), {
      createdBy: guest.localId, createdAt: now, expiresAt: Timestamp.fromMillis(now.toMillis() + 86400000),
    })
    await batch.commit()
  })
  const invitePath = '/join/' + inviteTrip + '/' + code + '?browser=1'
  await go(invitePath)
  await button('使用 Google 登入').waitFor()
  const inviteCode = heading('只用邀請碼加入')
  const computerNote = page.getByText(/^在電腦上請用 Google 帳號加入。/)
  assert.equal(await inviteCode.count(), Number(phone))
  assert.equal(await button('複製邀請碼').count(), Number(phone))
  assert.equal(await computerNote.count(), Number(!phone))
  await check('invite-before', [390, 1280])

  await signIn(page, guest)
  await go('/')
  await page.locator('.ticket-list a').first().waitFor()
  assert.equal(await footer.count(), 0)
  await menu.click()
  await popup.waitFor()
  assert.equal(await button('匯入行程').count(), 0)
  await button('我有邀請碼').waitFor()
  await check('guest-menu')

  await signIn(page)
  await go('/')
  await page.locator('.ticket-list a').first().waitFor()
  await menu.click()
  await popup.waitFor()
  const [titleRect, menuRect] = await Promise.all([menu.boundingBox(), popup.boundingBox()])
  assert.ok(Math.abs(titleRect.x - menuRect.x) < 1)
  assert.ok(menuRect.y >= titleRect.y + titleRect.height)
  await button('匯入行程').waitFor()
  await check('owner-menu')
  await menu.click()
  await popup.waitFor({ state: 'hidden' })
  await menu.click()
  await popup.waitFor()
  await page.mouse.click(width - 5, titleRect.y + titleRect.height + 12)
  await popup.waitFor({ state: 'hidden' })
  const newTrip = button('新增行程')
  const bounds = await newTrip.boundingBox()
  assert.ok(Math.abs(bounds.x * 2 + bounds.width - width) < 1)
  assert.equal(await footer.locator('button').count(), 1)
  await check('owner-list')
  const avatar = page.locator('.list-topbar [data-avatar="p03"]')
  await avatar.locator('img').evaluate(img => img.decode())
  assert.equal(await avatar.locator('img').getAttribute('src'), '/avatars/p03.webp')
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  await page.context().setOffline(true)
  try {
    assert.ok(await page.evaluate(async () => {
      const files = await Promise.all(Array.from({ length: 12 }, (_, i) =>
        fetch('/avatars/p' + String(i + 1).padStart(2, '0') + '.webp', { cache: 'no-store' })))
      return files.every(response => response.ok && response.headers.get('content-type')?.includes('image/webp'))
    }))
  } finally {
    await page.context().setOffline(false)
  }
  await newTrip.waitFor()
  await page.waitForFunction(() => document.querySelector('.trip-list-footer button')?.getAttribute('aria-disabled') === 'false')

  await newTrip.click()
  await page.getByLabel('行程名稱').fill('紙帆新行程 ' + width)
  const timezone = button('選擇當地時區')
  const chooseCountry = async (name, code) => {
    await button('＋ 新增國家').click()
    await page.getByRole('searchbox').fill(code)
    await button(name + ' ' + code).click()
    await button('返回行程表單').click()
  }
  const selectZone = async name => {
    await timezone.click()
    await page.getByRole('button', { name: new RegExp('^' + name) }).first().click()
  }
  await chooseCountry('奧地利', 'AT')
  assert.match(await timezone.innerText(), /中歐時間/)
  await button('移除奧地利').click()
  for (const [country, code] of [['葡萄牙', 'PT'], ['美國', 'US']]) {
    await chooseCountry(country, code)
    await page.getByText(country + '有不只一個時區，請選擇', { exact: true }).waitFor()
    assert.match(await timezone.innerText(), /請選擇/)
    assert.ok(await button('建立').isDisabled())
    await check(code === 'PT' ? 'timezone-portugal' : 'timezone-us')
    if (code === 'PT') await button('移除葡萄牙').click()
  }
  await selectZone('東部時間')
  assert.ok(await button('建立').isEnabled())
  await button('移除美國').click()
  await chooseCountry('葡萄牙', 'PT')
  assert.match(await timezone.innerText(), /東部時間/)
  await button('建立').click()
  await page.waitForURL(/\/trips\/[^/?]+$/)
  const createdId = new URL(page.url()).pathname.split('/').at(-1)
  await page.locator('.trip-workspace').waitFor()
  await page.getByRole('link', { name: '返回我的行程' }).click()
  await menu.waitFor()

  await menu.click()
  await button('匯入行程').waitFor()
  const backup = { format: 'travel-map-trip', version: 1, exportedAt: '2026-12-06T00:00:00Z',
    trip: { name: '虛構備份 ' + width, startDate: null, endDate: null, timezone: 'Asia/Taipei', offlineRegions: [], countries: ['AT'] },
    days: [], places: [], legs: [], legOptions: [] }
  await page.locator('input[accept=".json,application/json"]').setInputFiles({
    name: 'fixture.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  })
  await button('匯入').click()
  const success = page.locator('.trip-import-success')
  await success.waitFor()
  const importedId = (await success.getByRole('link', { name: '開啟新行程' }).getAttribute('href')).split('/').at(-1)
  const [feedbackRect, footerRect, createRect] = await Promise.all([success.locator('p').boundingBox(), footer.boundingBox(), newTrip.boundingBox()])
  assert.ok(feedbackRect.y + feedbackRect.height <= footerRect.y)
  assert.equal(feedbackRect.x, createRect.x)
  assert.equal(feedbackRect.width, createRect.width)
  await check('import-complete', [390, 1280])

  await go('/trips/' + tripId + '/settings')
  await page.locator('.member-profile-line [data-avatar="p03"] img').evaluate(img => img.decode())
  await page.locator('.member-profile-line [data-avatar="p07"] img').evaluate(img => img.decode())
  await check('members-legacy')
  assert.equal(await button('編輯個人資料').count(), 0)
  await go('/settings')
  await button('編輯個人資料').click()
  const profile = page.getByRole('dialog', { name: '編輯個人資料' })
  const portraits = profile.locator('.portrait-options .ui-button')
  assert.equal(await portraits.count(), 12)
  const rects = await portraits.evaluateAll(items => items.map(item => item.getBoundingClientRect().top))
  assert.deepEqual(rects.map(y => rects.filter(other => y === other).length), Array(12).fill(6))
  assert.equal(await button('熊・漁夫帽').getAttribute('aria-pressed'), 'true')
  await profile.locator('img').evaluateAll(images => Promise.all(images.map(img => img.decode())))
  await check('profile-editor')
  await button('取消').click()
  await go('/trips/' + tripId + '/settings')
  await button('編輯').click()
  assert.match(await timezone.innerText(), /中歐時間/)
  assert.doesNotMatch(await timezone.innerText(), /Europe\/Vienna/)
  await check('timezone-edit')
  await chooseCountry('葡萄牙', 'PT')
  assert.ok(await button('儲存').isDisabled())
  await selectZone('西歐時間')
  assert.ok(await button('儲存').isEnabled())

  await go('/settings')
  await page.locator('.profile-line [data-avatar="p03"] img').evaluate(img => img.decode())
  await check('account')

  await go(invitePath)
  await page.getByLabel('我確認要使用這份邀請加入行程').check()
  await button('加入行程').click()
  await heading('已加入行程').waitFor()
  const open = page.getByRole('link', { name: '開啟行程', exact: true })
  assert.equal(await open.getAttribute('href'), '/trips/' + inviteTrip)
  assert.equal(await open.evaluate(link => link.classList.contains('ui-primary')), !phone)
  assert.equal(await page.getByText(/^之後要在 iPhone 使用：/).count(), Number(!phone))
  await check('invite-after', [390, 1280])
  await env.withSecurityRulesDisabled(async admin => {
    const db = admin.firestore()
    const trip = (await getDocFromServer(doc(db, 'trips', inviteTrip))).data()
    assert.equal(trip.memberAvatars[uid], 'p03')
    assert.ok(trip.memberUids.includes(uid))
    const personal = (await getDocFromServer(doc(db, 'users', uid))).data()
    assert.equal(personal.name, trip.memberNames[uid])
    assert.equal(personal.avatar, 'p03')
    const cleanup = writeBatch(db)
    for (const id of [createdId, importedId, inviteTrip]) cleanup.delete(doc(db, 'trips', id))
    await cleanup.commit()
  })
  console.log(width + 'px fix4 D passed')
}
