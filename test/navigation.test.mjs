import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

async function browser(t, terminate) {
  const calls = []
  const events = []
  const listeners = new Map()
  class FakeLink {
    constructor(href, target = '', download = false) {
      this.url = new URL(href, 'https://app.example/')
      this.target = target
      this.download = download
    }
    get href() { return this.url.href }
    get origin() { return this.url.origin }
    get protocol() { return this.url.protocol }
    get pathname() { return this.url.pathname }
    get search() { return this.url.search }
    get hash() { return this.url.hash }
    closest() { return this }
    hasAttribute(name) { return name === 'download' && this.download }
  }
  const location = {
    href: 'https://app.example/', origin: 'https://app.example', protocol: 'https:', pathname: '/', search: '', hash: '',
    assign(url) { calls.push(['assign', url]) },
    replace(url) { calls.push(['replace', url]) },
    reload() { calls.push(['reload']) },
  }
  const addEventListener = (type, listener) => listeners.set(type, listener)
  for (const [name, value] of Object.entries({
    Element: FakeLink, location, document: { addEventListener }, window: { addEventListener },
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : Reflect.deleteProperty(globalThis, name))
  }
  const navigation = await import(`../src/navigation.ts?${encodeURIComponent(t.name)}`)
  const close = t.mock.fn(terminate)
  navigation.initNavigation(close, message => events.push(message))
  function click(target, extra = {}) {
    const event = { target, button: 0, defaultPrevented: false, preventDefault() { this.defaultPrevented = true }, ...extra }
    listeners.get('click')(event)
    return event.defaultPrevented
  }
  return { ...navigation, calls, events, close, click, FakeLink, listeners, location }
}

test('leavePage waits until Firestore closes and ignores duplicate departures', async t => {
  const closed = Promise.withResolvers()
  const nav = await browser(t, () => closed.promise)
  const leaving = nav.leavePage('/trips/fictional')
  assert.equal(nav.isLeavingPage(), true)
  await nav.leavePage('/settings', { replace: true })
  assert.deepEqual(nav.calls, [])
  closed.resolve()
  await leaving
  assert.equal(nav.close.mock.callCount(), 1)
  assert.deepEqual(nav.calls, [['assign', '/trips/fictional']])
  assert.match(nav.events[0], /^離開頁面：關閉資料庫（\d+ ms）$/)
})

test('leavePage continues after the three-second deadline even if Firestore never closes', async t => {
  const nav = await browser(t, () => new Promise(() => {}))
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const leaving = nav.leavePage('/')
  await Promise.resolve()
  t.mock.timers.tick(2999)
  assert.deepEqual(nav.calls, [])
  t.mock.timers.tick(1)
  await leaving
  assert.deepEqual(nav.calls, [['assign', '/']])
  assert.deepEqual(nav.events, ['離開頁面：關閉資料庫（逾時）'])
})

test('leavePage replaces the URL even if termination rejects', async t => {
  const nav = await browser(t, () => Promise.reject(new Error('close failed')))
  await nav.leavePage('/settings', { replace: true })
  assert.deepEqual(nav.calls, [['replace', '/settings']])
  assert.match(nav.events[0], /失敗/)
})

test('prepareToLeave closes Firestore once without navigating and allows a later replacement', async t => {
  const nav = await browser(t, async () => {})
  assert.equal(nav.isDatabaseClosingError({ code: 'failed-precondition' }), false)
  assert.equal(await nav.prepareToLeave(), true)
  assert.equal(nav.isDatabaseClosingError({ code: 'failed-precondition' }), true)
  assert.equal(nav.isDatabaseClosingError(new Error('The client has already been terminated.')), true)
  assert.equal(nav.isDatabaseClosingError({ code: 'permission-denied' }), false)
  assert.deepEqual(nav.calls, [])
  await nav.leavePage('/settings', { replace: true })
  assert.equal(nav.close.mock.callCount(), 1)
  assert.deepEqual(nav.calls, [['replace', '/settings']])
})

test('replacing the current URL with a fragment reloads the terminated document', async t => {
  const nav = await browser(t, async () => {})
  nav.location.href += '#contact'
  await nav.leavePage(nav.location.href, { replace: true })
  assert.deepEqual(nav.calls, [['reload']])
})

test('a back/forward cache restore reopens the page after a previous departure', async t => {
  const nav = await browser(t, async () => {})
  const pageShow = nav.listeners.get('pageshow')
  pageShow({ persisted: true })
  assert.deepEqual(nav.calls, [])
  await nav.leavePage('/settings')
  pageShow({ persisted: false })
  assert.deepEqual(nav.calls, [['assign', '/settings']])
  pageShow({ persisted: true })
  await nav.prepareToLeave()
  assert.equal(nav.close.mock.callCount(), 1)
  assert.deepEqual(nav.calls, [['assign', '/settings'], ['replace', 'https://app.example/']])
})

test('document navigation only intercepts ordinary same-origin links after other handlers run', async t => {
  const nav = await browser(t, async () => {})
  const link = new nav.FakeLink('/settings', '_self')
  for (const extra of [{ defaultPrevented: true }, { button: 1 }, { altKey: true }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) {
    assert.equal(nav.click(link, extra), !!extra.defaultPrevented)
  }
  for (const ignored of [new nav.FakeLink('/#section'), new nav.FakeLink('https://external.example'),
    new nav.FakeLink('/settings', '_blank'), new nav.FakeLink('/file', '', true)]) {
    assert.equal(nav.click(ignored), false)
  }
  assert.equal(nav.isLeavingPage(), false)
  assert.equal(nav.click(link), true)
  await nav.prepareToLeave()
  assert.deepEqual(nav.calls, [['assign', 'https://app.example/settings']])
})

test('all app navigation goes through leavePage (SPEC CK)', async () => {
  const root = new URL('../src/', import.meta.url)
  const violations = []
  const forbiddenMethods = new Set(['assign', 'replace', 'reload'])
  function property(node) {
    if (ts.isPropertyAccessExpression(node)) return node.name.text
    if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression)) return node.argumentExpression.text
  }
  const isLocation = node => ts.isIdentifier(node) ? node.text === 'location' : property(node) === 'location'
  for (const file of await readdir(root, { recursive: true })) {
    if (file === 'navigation.ts' || !/\.tsx?$/.test(file) || /(?:^|[\\/])(?:__tests__|tests?)[\\/]|\.(?:test|spec)\.tsx?$/.test(file)) continue
    const source = ts.createSourceFile(file, await readFile(new URL(file.replaceAll('\\', '/'), root), 'utf8'), ts.ScriptTarget.Latest, true)
    function visit(node) {
      const access = ts.isCallExpression(node) ? node.expression
        : ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken ? node.left : undefined
      if (access && (ts.isPropertyAccessExpression(access) || ts.isElementAccessExpression(access))) {
        const name = property(access)
        const forbidden = ts.isCallExpression(node) ? forbiddenMethods.has(name) && isLocation(access.expression)
          : name === 'location' || name === 'href' && isLocation(access.expression)
        if (forbidden) violations.push(`${file}:${source.getLineAndCharacterOfPosition(access.getStart()).line + 1}`)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  assert.deepEqual(violations, [], '換頁請用 leavePage（SPEC 決策 CK）')
})
