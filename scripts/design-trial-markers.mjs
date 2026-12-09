import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = new URL('../docs/screenshots/design-trials/', import.meta.url)
const viewport = { width: 390, height: 844 }
const captures = [
  { name: 'marker-old-z14', params: { zoom: 14, style: 'old' } },
  { name: 'marker-new-z14', params: { zoom: 14 }, diameter: 24 },
  { name: 'marker-new-z12', params: { zoom: 12 }, diameter: 19.2 },
  { name: 'marker-new-z16', params: { zoom: 16 }, diameter: 24 },
  { name: 'marker-new-selected', params: { zoom: 14, selected: 'day1-3' }, diameter: 24 },
  { name: 'marker-new-selected-candidate', params: { zoom: 14, selected: 'food' }, diameter: 24 },
  { name: 'marker-new-selected-lodging', params: { zoom: 14, selected: 'lodging' }, diameter: 24 },
  { name: 'marker-new-z14-large', params: { zoom: 14, size: 'large' }, diameter: 27 },
  { name: 'marker-icons', params: { view: 'icons' } },
]

async function verifyMap(page, { name, params, diameter }) {
  await page.waitForFunction(() => {
    return document.querySelector('#map')?.getAttribute('aria-busy') === 'false' ||
      !document.querySelector('#map-error')?.hidden
  }, null, { timeout: 45_000 })
  const error = await page.locator('#map-error').getAttribute('data-detail')
  assert.equal(error, null, `${name}: basemap error: ${error}`)

  const layout = await page.locator('[data-place]').evaluateAll(buttons => {
    const lodging = buttons.find(button => button.dataset.place === 'lodging')
    const rect = lodging.getBoundingClientRect()
    const aboveLodging = document.elementFromPoint(rect.x + 22, rect.y + 22)?.closest('[data-place]')?.dataset.place
    return {
      aboveLodging,
      markers: buttons.map(button => {
        const hitbox = button.getBoundingClientRect()
        const face = button.querySelector('.marker-face')
        return {
          id: button.dataset.place,
          width: hitbox.width,
          height: hitbox.height,
          face: face?.getBoundingClientRect().width,
          stack: Number(button.style.zIndex),
          selected: button.getAttribute('aria-pressed') === 'true',
        }
      }),
    }
  })
  assert.equal(layout.markers.length, 16)
  assert.ok(layout.markers.every(marker => Math.abs(marker.width - 44) < 0.05 && Math.abs(marker.height - 44) < 0.05),
    `${name}: incorrect touch area`)
  const selected = layout.markers.filter(marker => marker.selected)
  assert.deepEqual(selected.map(marker => marker.id), params.selected ? [params.selected] : [])

  if (params.style === 'old') {
    assert.notEqual(layout.aboveLodging, 'lodging', 'The old comparison should reproduce the overlap')
    return
  }

  const lodging = layout.markers.find(marker => marker.id === 'lodging')
  const regular = layout.markers.filter(marker => marker !== lodging && !marker.selected)
  assert.ok(regular.every((marker, i) => i === 0 || marker.stack > regular[i - 1].stack))
  assert.ok(regular.every(marker => marker.stack < lodging.stack), `${name}: lodging should stack above regular markers`)
  if (selected.length) {
    assert.ok(layout.markers.every(marker => marker === selected[0] || marker.stack < selected[0].stack))
  } else {
    assert.equal(layout.aboveLodging, 'lodging', `${name}: a neighbor covered the lodging marker`)
  }
  for (const marker of layout.markers) {
    assert.ok(Math.abs(marker.face - diameter * (marker.selected ? 1.3 : 1)) < 0.05, `${name}: incorrect artwork size`)
  }
}

await mkdir(output, { recursive: true })
const server = await createServer({ root, server: { host: '127.0.0.1', strictPort: false, open: false } })
try {
  await server.listen()
  const { port } = server.httpServer.address()
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
  try {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
    for (const capture of captures) {
      const { name, params } = capture
      const url = new URL('/design-trials/markers.html', `http://127.0.0.1:${port}`)
      url.search = new URLSearchParams(params).toString()
      const response = await page.goto(url.href)
      assert.ok(response.ok(), `Could not open ${url}`)
      if (params.view === 'icons') {
        await page.locator('#icons').waitFor()
        assert.equal(await page.locator('#icons tbody tr').count(), 9)
        assert.equal(await page.locator('#icons [data-selected] svg .selected-shape:visible').count(), 9)
        assert.ok(await page.locator('#icons table').evaluate(table => table.getBoundingClientRect().bottom < innerHeight))
      } else {
        await verifyMap(page, capture)
      }
      await page.evaluate(() => document.fonts.ready)
      const filename = `${name}.png`
      await page.screenshot({ path: fileURLToPath(new URL(filename, output)) })
      console.log(filename)
      if (params.size === 'large') {
        const marker = page.locator('[data-place="day1-2"]')
        await marker.tap()
        assert.equal(await marker.getAttribute('aria-pressed'), 'true')
        await page.touchscreen.tap(10, 10)
        assert.equal(await marker.getAttribute('aria-pressed'), 'false')
      }
    }
  } finally {
    await browser.close()
  }
} finally {
  await server.close()
}
