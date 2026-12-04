import assert from 'node:assert/strict'
import test from 'node:test'
import { clearNetworkMessageOnReconnect, offlineHint } from '../src/trips/online.ts'

function browser(t) {
  const network = { onLine: false }
  const window = new EventTarget()
  const document = new EventTarget()
  const stops = []
  t.after(() => stops.forEach(stop => stop()))
  for (const [name, value] of Object.entries({ window, document, navigator: network })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : Reflect.deleteProperty(globalThis, name))
  }
  function message(initial) {
    let shown = initial
    const stop = clearNetworkMessageOnReconnect(update => { shown = update(shown) })
    stops.push(stop)
    return { get text() { return shown }, show: value => { shown = value }, stop }
  }
  return { network, window, document, message }
}

test('online clears all network hints and preserves a write rejection', t => {
  const { network, window, message } = browser(t)
  const notices = [message(offlineHint), message(offlineHint), message('地點未儲存：權限被拒')]
  window.dispatchEvent(new Event('offline'))
  assert.deepEqual(notices.map(notice => notice.text), [offlineHint, offlineHint, '地點未儲存：權限被拒'])

  network.onLine = true
  window.dispatchEvent(new Event('online'))
  assert.deepEqual(notices.map(notice => notice.text), ['', '', '地點未儲存：權限被拒'])

  network.onLine = false
  window.dispatchEvent(new Event('offline'))
  assert.equal(notices[0].text, '')
  notices[0].show(offlineHint)
  assert.equal(notices[0].text, offlineHint)
})

test('returning to the page rechecks connectivity when the browser missed the online event', t => {
  const { network, window, document, message } = browser(t)
  const stillOpen = message(offlineHint)
  const closed = message(offlineHint)
  closed.stop()

  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(stillOpen.text, offlineHint)

  network.onLine = true
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(stillOpen.text, '')
  assert.equal(closed.text, offlineHint)

  network.onLine = false
  stillOpen.show(offlineHint)
  network.onLine = true
  window.dispatchEvent(new Event('pageshow'))
  assert.equal(stillOpen.text, '')
})
