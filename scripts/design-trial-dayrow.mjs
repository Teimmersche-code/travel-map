import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const output = new URL('../docs/screenshots/design-trials/', import.meta.url)
const configFile = fileURLToPath(new URL('../design-trials/deploy/vite.config.ts', import.meta.url))
const preview = process.argv[2]
const viewport = { width: 390, height: 844 }

async function ready(page) {
  await page.waitForFunction(() => document.querySelector('#map')?.getAttribute('aria-busy') === 'false',
    null, { timeout: 60_000 })
  assert.equal(await page.locator('#map-error').isVisible(), false, 'The basemap reported an error')
  await page.evaluate(() => document.fonts.ready)
}

async function select(page, version, size = 'standard') {
  const toggle = page.getByRole('button', { name: '體驗設定' })
  await toggle.tap()
  await page.locator('#preferences').waitFor()
  await page.locator(`#preferences button[data-version="${version}"]`).tap()
  await page.locator(`#preferences button[data-size="${size}"]`).tap()
  await toggle.tap()
}

async function drag(page, selector, dx, dy) {
  const area = await page.locator(selector).boundingBox()
  const client = await page.context().newCDPSession(page)
  const x = area.x + area.width / 2
  const y = area.y + area.height / 2
  try {
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] })
    for (let step = 1; step <= 8; step++) {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove', touchPoints: [{ x: x + dx * step / 8, y: y + dy * step / 8, id: 1 }],
      })
    }
    if (dx) {
      // Let native swipe momentum settle before the next independent touch.
      await page.locator(selector).evaluate(() => new Promise(resolve => setTimeout(resolve, 150)))
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } finally {
    await client.detach()
  }
  if (selector === '#panel-grip') {
    await page.locator('#panel').evaluate(el => Promise.allSettled(el.getAnimations().map(animation => animation.finished)))
  }
}

async function capture(page, name) {
  await ready(page)
  const path = fileURLToPath(new URL(`dayrow-${name}.png`, output))
  await page.screenshot({ path, animations: 'disabled' })
  console.log(`dayrow-${name}.png`)
}

async function checkMarkers(page, count) {
  await ready(page)
  const markers = page.locator('#map .marker-button')
  assert.equal(await markers.count(), count)
  const ids = await markers.evaluateAll(buttons => buttons.map(button => button.dataset.place))
  const rows = await page.locator('#place-list [data-place]').evaluateAll(buttons => buttons.map(button => button.dataset.place))
  assert.deepEqual([...ids].sort(), [...rows].sort(), 'The map and list should have the same places')
}

async function captureTrial(page, url) {
  await checkMarkers(page, 35)
  assert.equal(await page.locator('#panel').getAttribute('data-snap'), 'half')
  await page.locator('#chips [data-filter="0"]').tap()
  await checkMarkers(page, 4)
  await capture(page, 'current')
  await drag(page, '#chips', -270, 0)
  assert.ok(await page.locator('#chips').evaluate(el => el.scrollLeft > 100), 'Current chips should scroll by touch')

  await select(page, 'short')
  await capture(page, '1')
  const fixed = page.locator('#open-overview')
  const fixedBefore = await fixed.boundingBox()
  await drag(page, '#chips', -230, 0)
  assert.equal((await fixed.boundingBox()).x, fixedBefore.x)
  await fixed.tap()
  const overview = page.getByRole('dialog', { name: '天數總覽' })
  assert.equal(await overview.locator('.overview-day').count(), 11)
  assert.equal(await overview.locator('#add-day').isVisible(), false)
  await overview.locator('[data-day="10"]').tap()
  assert.equal(await overview.isVisible(), false)
  await checkMarkers(page, 2)
  const revealed = await page.locator('#chips [aria-pressed="true"]').boundingBox()
  const scroller = await page.locator('#chips').boundingBox()
  assert.ok(revealed.x >= scroller.x && revealed.x + revealed.width <= scroller.x + scroller.width)

  await select(page, 'h')
  await page.reload()
  await checkMarkers(page, 35)
  assert.equal(await page.locator('html').getAttribute('data-version'), 'h')
  const middle = page.locator('#middle-day')
  const previous = page.locator('#previous')
  const next = page.locator('#next')
  await capture(page, 'h-all')
  assert.equal(await previous.isVisible(), false)
  assert.equal(await next.isVisible(), false)
  await middle.tap()
  assert.equal(await previous.isVisible(), false)
  for (let day = 1; day <= 4; day++) {
    await next.tap()
    if (day === 2) {
      assert.equal(await page.getByText('這天還沒有地點').isVisible(), true)
      assert.equal(await page.locator('#map .marker-button').count(), 0)
    }
  }
  await checkMarkers(page, 5)
  assert.equal(await previous.isVisible(), true)
  assert.equal(await next.isVisible(), true)
  await capture(page, 'h-day')
  await page.locator('#segments [data-filter="candidates"]').tap()
  await checkMarkers(page, 6)
  assert.equal(await previous.isVisible(), false)
  assert.match(await middle.getAttribute('aria-label'), /白嶺舊城/)
  await middle.tap()
  await checkMarkers(page, 5)

  await page.locator('#edit').tap()
  assert.equal(await page.locator('#edit').getAttribute('aria-pressed'), 'true', 'Edit mode should toggle on')
  await middle.tap()
  await overview.waitFor()
  const add = overview.locator('#add-day')
  await add.waitFor()
  await page.locator('#overview-scroll').evaluate(el => { el.scrollTop = el.scrollHeight })
  assert.equal(await add.isVisible(), true)
  await capture(page, 'h-overview')
  await add.tap()
  assert.equal(await overview.getByText('試作頁不支援').isVisible(), true)
  await drag(page, '#overview-grip', 0, 66)
  assert.equal(await overview.isVisible(), false)
  await middle.tap()
  await page.touchscreen.tap(8, 14)
  assert.equal(await overview.isVisible(), false)
  await middle.tap()
  await overview.locator('[data-day="10"]').tap()
  assert.equal(await next.isVisible(), false)
  assert.equal(await previous.isVisible(), true)
  assert.equal(await page.locator('#middle').evaluate(el => el.classList.contains('unscheduled')), true)
  await page.locator('#edit').tap()

  await page.setViewportSize({ ...viewport, width: 375 })
  await select(page, 'h', 'large')
  await middle.tap()
  await overview.locator('[data-day="4"]').tap()
  await checkMarkers(page, 5)
  const layout = await middle.evaluate(button => {
    const date = button.querySelector('.segment-date')
    const title = button.querySelector('.segment-title')
    const canvas = document.createElement('canvas').getContext('2d')
    const style = getComputedStyle(title)
    canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const available = title.clientWidth
    let shown = 0
    while (shown < title.textContent.length &&
      canvas.measureText(title.textContent.slice(0, shown + 1) + '…').width <= available) shown++
    return { date: date.textContent, shown, shownText: title.textContent.slice(0, shown),
      width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }
  })
  assert.equal(layout.date, '5/12（二）')
  assert.ok(layout.shown >= 3, JSON.stringify(layout))
  assert.equal(layout.width, layout.scrollWidth)
  const hitBoxes = await page.locator('#day-row button:visible').evaluateAll(buttons =>
    buttons.map(button => ({ width: button.offsetWidth, height: button.offsetHeight })))
  assert.ok(hitBoxes.every(box => box.width >= 44 && box.height >= 44), JSON.stringify(hitBoxes))
  console.log(`375px large: ${layout.date}${layout.shownText}… (${layout.shown} title characters)`)
  await capture(page, 'h-large-se')
  await page.goto(url, { waitUntil: 'load' })
  assert.equal(await page.locator('html').getAttribute('data-font-size'), 'large')
  assert.equal(await page.locator('html').getAttribute('data-version'), 'h')
  await drag(page, '#panel-grip', 0, -125)
  assert.equal(await page.locator('#panel').getAttribute('data-snap'), 'full')
  await drag(page, '#panel-grip', 0, 220)
  assert.equal(await page.locator('#panel').getAttribute('data-snap'), 'half')
  await drag(page, '#panel-grip', 0, 190)
  assert.equal(await page.locator('#panel').getAttribute('data-snap'), 'collapsed')
  await drag(page, '#panel-grip', 0, -185)
  assert.equal(await page.locator('#panel').getAttribute('data-snap'), 'half')
  await ready(page)
}

const server = preview ? undefined : await createServer({
  configFile, server: { host: '127.0.0.1', port: 0, open: false },
})
try {
  await server?.listen()
  const url = preview ?? `http://127.0.0.1:${server.httpServer.address().port}/dayrow.html`
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
  try {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
    page.setDefaultTimeout(10_000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`) })
    try {
      const response = await page.goto(url)
      assert.ok(response?.ok(), `Could not open ${url}`)
      assert.equal(await page.title(), '試作行程｜GuideMap')
      if (preview) {
        await checkMarkers(page, 35)
        await select(page, 'h', 'large')
        await page.locator('#middle-day').tap()
        await checkMarkers(page, 4)
        await page.locator('#middle-day').tap()
        assert.equal(await page.getByRole('dialog', { name: '天數總覽' }).isVisible(), true)
        assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0)
        console.log(`Preview verified: ${url}`)
      } else {
        await mkdir(output, { recursive: true })
        await captureTrial(page, url)
      }
    } finally {
      assert.deepEqual(errors, [], 'Browser errors')
    }
  } finally {
    await browser.close()
  }
} finally {
  await server?.close()
}
