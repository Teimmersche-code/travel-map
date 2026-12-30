import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { base, flow, redirect } from './flow.mjs'

const api = flow(fetch)

test('Chromium 送出同意與取消表單後的轉址', async t => {
  const registration = await api.register()
  assert.equal(registration.status, 201)
  const { client_id } = await registration.json()
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  t.after(() => browser.close())

  for (const [button, target, parameter, value] of [
    ['同意並登入', 'https://accounts.google.com/o/oauth2/v2/auth', 'prompt', 'select_account'],
    ['取消', redirect, 'error', 'access_denied'],
  ]) {
    await t.test(button, async t => {
      const page = await browser.newPage()
      t.after(() => page.close())
      const violations = []
      page.on('console', message => {
        if (message.text().includes('form-action')) violations.push('form-action')
      })
      // Playwright routing only handles the first request in a redirect chain.
      const session = await page.context().newCDPSession(page)
      await session.send('Fetch.enable', {
        patterns: ['https://accounts.google.com/*', 'https://claude.ai/*'].map(urlPattern => ({ urlPattern })),
      })
      const requests = []
      session.on('Fetch.requestPaused', async ({ requestId, request }) => {
        requests.push(new URL(request.url))
        await session.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })
      })
      const response = await page.goto(base + api.authorizePath(client_id))
      assert.equal(response.status(), 200)
      await page.getByRole('button', { name: button }).click({ timeout: 5000 })
      assert.equal(requests.length, 1, `轉址請求數量錯誤，CSP 違規項目：${violations.join(', ')}`)
      const [url] = requests
      assert.equal(url.origin + url.pathname, target)
      assert.equal(url.searchParams.get(parameter), value)
    })
  }
})
