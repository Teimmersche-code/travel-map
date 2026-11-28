import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const output = new URL('../docs/screenshots/pr1/', import.meta.url)
const cities = [
  { name: 'salzburg', latitude: '47.7995', longitude: '13.0440' },
  { name: 'vienna', latitude: '48.2085', longitude: '16.3730' },
]

const server = await preview()
let browser
try {
  await mkdir(output, { recursive: true })
  browser = await chromium.launch({ channel: 'chrome' })
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  })
  for (const { name, latitude, longitude } of cities) {
    for (const zoom of [13, 15, 17]) {
      const page = await context.newPage()
      try {
        const errors = []
        let tilesLoaded = 0
        page.on('pageerror', error => errors.push(error.message))
        page.on('console', message => {
          if (message.type() === 'error') errors.push(message.text())
        })
        page.on('requestfailed', request => {
          const reason = request.failure()?.errorText
          if (reason !== 'net::ERR_ABORTED') errors.push(`${reason} ${request.url()}`)
        })
        page.on('response', response => {
          if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`)
          const url = new URL(response.url())
          if (url.hostname === 'tiles.openfreemap.org') {
            if (response.fromServiceWorker()) errors.push(`Service Worker intercepted ${url}`)
            if (response.ok() && url.pathname.endsWith('.pbf')) tilesLoaded++
          }
        })
        const filename = `${name}-z${zoom}.png`
        await page.goto(`http://localhost:5173/#map=${zoom}/${latitude}/${longitude}`)
        await page.locator('main.map[aria-busy="false"]').waitFor({ timeout: 45_000 }).catch(error => {
          throw new Error([filename, ...errors, error.message].join('\n'), { cause: error })
        })
        assert.deepEqual(errors, [], filename)
        assert.ok(tilesLoaded > 0, `${filename} did not load any vector tiles`)
        const attribution = page.locator('.maplibregl-ctrl-attrib a')
        assert.deepEqual(await attribution.allTextContents(), [
          'OpenFreeMap', '© OpenMapTiles', '© OpenStreetMap contributors',
        ])
        await page.screenshot({ path: fileURLToPath(new URL(filename, output)) })
        console.log(filename)
      } finally {
        await page.close()
      }
    }
  }
} finally {
  await browser?.close()
  await new Promise((resolve, reject) => {
    server.httpServer.close(error => error ? reject(error) : resolve())
  })
}
