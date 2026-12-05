import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  await page.goto(new URL('../public/icon.svg', import.meta.url).href)
  for (const size of [192, 512]) {
    await page.setViewportSize({ width: size, height: size })
    await page.screenshot({ path: fileURLToPath(new URL(`../public/icon-${size}.png`, import.meta.url)) })
  }
} finally {
  await browser.close()
}
