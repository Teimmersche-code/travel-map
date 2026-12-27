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
  const entries = []
  let index = 0
  function update(url, state) {
    const next = new URL(url ?? location.href, location.href)
    Object.assign(location, { href: next.href, pathname: next.pathname, search: next.search, hash: next.hash })
    history.state = state
    entries[index] = { url: next.href, state }
  }
  const history = {
    state: null,
    replaceState(state, _, url) { update(url, state) },
    pushState(state, _, url) { entries.length = ++index; update(url, state) },
    back() { this.go(-1) },
    go(delta) {
      index += delta
      update(entries[index].url, entries[index].state)
      listeners.get('popstate')({ state: history.state })
    },
  }
  const addEventListener = (type, listener) => listeners.set(type, listener)
  for (const [name, value] of Object.entries({
    Element: FakeLink, location, history, document: { addEventListener }, window: { addEventListener, scrollTo() {} },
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
  assert.equal(nav.currentUrl(), 'https://app.example/settings')
  assert.equal(nav.isLeavingPage(), false)
  assert.equal(nav.close.mock.callCount(), 0)
  assert.deepEqual(nav.calls, [])
})

test('app navigation publishes push, back, forward and parent replacement without closing Firestore', async t => {
  const nav = await browser(t, async () => {})
  const paths = []
  nav.subscribeNavigation(() => paths.push(nav.location.pathname))
  nav.navigate('/trips/star')
  nav.navigate('/trips/star/settings')
  nav.navigate('/trips/star', { back: true })
  history.go(1)
  nav.navigate('/', { back: true })
  assert.deepEqual(paths, ['/trips/star', '/trips/star/settings', '/trips/star', '/trips/star/settings', '/'])
  assert.equal(history.state.index, 2)
  assert.equal(nav.close.mock.callCount(), 0)
})

test('a guarded browser traversal restores the original URL until confirmed', async t => {
  const nav = await browser(t, async () => {})
  nav.navigate('/trips/star')
  nav.navigate('/trips/star/settings')
  let discard
  nav.guardNavigation(leave => { discard = leave })
  history.go(-2)
  assert.equal(nav.location.pathname, '/trips/star/settings')
  assert.equal(nav.currentUrl(), nav.location.href)
  history.back()
  discard()
  assert.equal(nav.location.pathname, '/trips/star')
  assert.equal(nav.isLeavingPage(), false)
})

test('same-page fragments and map hashes do not publish a screen change', async t => {
  const nav = await browser(t, async () => {})
  const change = t.mock.fn()
  nav.subscribeNavigation(change)
  history.replaceState(history.state, '', '/#map=4/1/2')
  nav.listeners.get('popstate')({ state: history.state })
  assert.equal(change.mock.callCount(), 0)
})

test('an activated worker waits for the list and all operations before reloading once', async t => {
  const nav = await browser(t, async () => {})
  const workers = new EventTarget()
  workers.controller = { state: 'activated' }
  const storage = new Map()
  const cache = { keys: async () => [{ url: 'https://app.example/index.html?__WB_REVISION__=new' }] }
  for (const [name, value] of Object.entries({
    navigator: { serviceWorker: workers, onLine: true },
    sessionStorage: { getItem: key => storage.get(key), setItem: (key, version) => storage.set(key, version) },
    caches: { keys: async () => ['workbox-precache-v2-https://app.example/'], open: async () => cache },
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : Reflect.deleteProperty(globalThis, name))
  }
  window.caches = caches
  document.querySelector = () => null
  const core = await import('../src/navigation.ts')
  core.initNavigation(nav.close, () => {})
  const update = await import('../src/app-update.ts')
  update.initAppUpdates()
  const finishEdit = update.beginOperation()
  const finishDownload = update.beginOperation()
  workers.dispatchEvent(new Event('controllerchange'))
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(nav.close.mock.callCount(), 0)
  update.setListVisible(true)
  finishEdit()
  assert.equal(nav.close.mock.callCount(), 0)
  finishDownload()
  await core.prepareToLeave()
  assert.equal(nav.close.mock.callCount(), 1)
  assert.deepEqual(nav.calls, [['replace', location.href]])
})

test('only approved files may use full-document navigation (SPEC CK and DM)', async () => {
  const root = new URL('../src/', import.meta.url)
  const violations = []
  const allowed = new Set(['main.tsx', 'Account.tsx', 'firebase/account.ts', 'firebase/clear-cache.ts', 'app-update.ts', 'ui/lazy-screen.tsx'])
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
      if (ts.isCallExpression(node) && ['leavePage', 'prepareToLeave'].includes(node.expression.getText(source)) &&
          !allowed.has(file.replaceAll('\\', '/'))) violations.push(file)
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
  assert.deepEqual(violations, [], '換頁請用 navigation.ts（SPEC 決策 CK、DM）')
})
