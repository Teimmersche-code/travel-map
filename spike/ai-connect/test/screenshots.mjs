import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { base, flow } from './flow.mjs'
import { format } from '../src/format.mjs'

const api = flow(fetch)
const client = (await (await api.register()).json()).client_id
const browser = await chromium.launch({ channel: 'chrome', headless: true })
await mkdir('screenshots', { recursive: true })
try {
  for (const width of [390, 820, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin === base) return route.continue()
      return route.abort()
    })
    await page.addInitScript(text => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { readText: async () => text },
        configurable: true,
      })
    }, format)
    await page.goto(base + '/paste')
    await page.locator('#paste').click()
    await page.locator('article').last().waitFor()
    assert.equal(await page.locator('#count').textContent(), '讀到 2 筆，已勾選 2 筆')
    await page.locator('input').last().uncheck()
    assert.equal(await page.locator('#count').textContent(), '讀到 2 筆，已勾選 1 筆')
    await page.screenshot({ path: `screenshots/paste-${width}.png`, fullPage: true })
    await page.evaluate(() => {
      navigator.clipboard.readText = async () => { throw new Error('denied') }
    })
    await page.locator('#paste').click()
    assert.match(await page.locator('#message').textContent(), /手動貼上/)
    const bad = format.replace('範例博物館', '<img src=x onerror=alert(1)>')
      .replace('https://example.com', 'javascript:alert(1)')
    await page.locator('textarea').fill(bad)
    assert.equal(await page.locator('img').count(), 0)
    assert.equal(await page.locator('a').count(), 1)
    assert.match(await page.locator('article').first().textContent(), /javascript:/)
    await page.locator('summary').click()
    assert.equal(await page.locator('#original').textContent(), bad)

    const consent = await api.consent(client)
    await page.route('**/authorize', route => route.fulfill({
      body: consent.html, contentType: 'text/html; charset=utf-8',
    }))
    await page.goto(base + '/authorize')
    await page.screenshot({ path: `screenshots/consent-${width}.png`, fullPage: true })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.close()
  }
} finally {
  await browser.close()
}
