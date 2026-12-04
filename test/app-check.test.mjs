import assert from 'node:assert/strict'
import test from 'node:test'
import { deleteApp, initializeApp } from 'firebase/app'
import { CustomProvider, getToken, initializeAppCheck } from 'firebase/app-check'
import { AppCheckTimeout, createAppCheckExchange } from '../src/firebase/app-check.ts'
import { createReconnect } from '../src/firebase/reconnect.ts'

function fixture(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const online = { onLine: true }
  const browser = {}
  const scripts = []
  const dom = {
    createElement: () => ({ removed: false, remove() { this.removed = true } }),
    head: { appendChild: script => scripts.push(script) },
  }
  for (const [key, value] of Object.entries({ navigator: online, window: browser, document: dom })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : Reflect.deleteProperty(globalThis, key))
  }
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ token: 'test-token', ttl: '3600s' }))
  const events = []
  const config = { projectId: 'demo', appId: 'demo-app', apiKey: 'fixture-key' }
  const app = initializeApp(config, t.name)
  t.after(() => deleteApp(app))
  const check = initializeAppCheck(app, {
    provider: new CustomProvider({ getToken: createAppCheckExchange(config, 'site-key', event => events.push(event)) }),
  })
  const failures = []
  let paused = false
  const ready = Promise.withResolvers()
  const reconnect = createReconnect({
    online: () => online.onLine,
    pause: async () => { paused = true },
    token: async () => { assert.equal((await getToken(check)).token, 'test-token') },
    resume: async () => { paused = false },
    ready: ready.resolve,
    failed: error => failures.push(error),
  })
  function load(script, execute) {
    browser.grecaptcha = { enterprise: { ready: callback => callback(), execute } }
    script.onload()
  }
  return { online, scripts, fetch, events, check, failures, reconnect, ready: ready.promise, paused: () => paused, load }
}

async function waitForScript(browser, index) {
  for (let turn = 0; turn < 20; turn++) {
    if (browser.scripts[index]) return browser.scripts[index]
    await new Promise(resolve => setImmediate(resolve))
  }
  assert.fail('Expected a reCAPTCHA script to be inserted')
}

test('a stalled App Check exchange times out, releases the SDK request, and retries before Firestore resumes', { timeout: 5000 }, async t => {
  const browser = fixture(t)
  const late = Promise.withResolvers()
  const started = Promise.withResolvers()
  let executions = 0
  const first = browser.reconnect()
  browser.load(await waitForScript(browser, 0), async () => {
    executions++
    started.resolve()
    return executions === 1 ? late.promise : 'fresh-attestation'
  })
  await started.promise
  t.mock.timers.tick(15_000)
  await first
  assert.ok(browser.failures[0] instanceof AppCheckTimeout)
  assert.equal(browser.paused(), true)
  assert.equal(browser.fetch.mock.callCount(), 0)
  assert.deepEqual(browser.events, ['App Check 換發憑證逾時'])

  t.mock.timers.tick(1999)
  assert.equal(executions, 1)
  t.mock.timers.tick(1)
  await browser.ready
  assert.equal(browser.paused(), false)
  assert.equal(executions, 2)
  assert.equal(browser.fetch.mock.callCount(), 1)
  assert.deepEqual(browser.events, ['App Check 換發憑證逾時', 'App Check 憑證換發已復原'])
  late.resolve('expired-attempt')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(browser.fetch.mock.callCount(), 1)
})

test('offline startup skips reCAPTCHA and a failed script is replaced before Firestore resumes', { timeout: 5000 }, async t => {
  const browser = fixture(t)
  browser.online.onLine = false
  await browser.reconnect()
  await assert.rejects(getToken(browser.check), { code: 'appCheck/offline' })
  assert.equal(browser.scripts.length, 0)
  assert.equal(browser.paused(), true)

  browser.online.onLine = true
  const first = browser.reconnect()
  const failedScript = await waitForScript(browser, 0)
  failedScript.onerror()
  await first
  assert.equal(failedScript.removed, true)
  assert.equal(browser.paused(), true)
  assert.equal(browser.fetch.mock.callCount(), 0)
  assert.equal(browser.failures[0].code, 'appCheck/recaptcha-script')
  assert.deepEqual(browser.events, ['reCAPTCHA 指令碼載入失敗'])

  t.mock.timers.tick(2000)
  const replacement = await waitForScript(browser, 1)
  assert.equal(replacement.src, 'https://www.google.com/recaptcha/enterprise.js?render=site-key')
  browser.load(replacement, async () => 'fresh-attestation')
  await browser.ready
  assert.equal(browser.paused(), false)
  assert.equal(replacement.removed, false)
  assert.deepEqual(browser.events, ['reCAPTCHA 指令碼載入失敗', 'App Check 憑證換發已復原'])
})
