import { isLeavingPage, leavePage } from './navigation.ts'

const versionKey = 'travel-map:reloaded-version'
let pending: string | undefined
let operations = 0
let onList = false

function checkReload() {
  if (!pending || !onList || operations || !navigator.onLine || isLeavingPage()) return
  if (location.pathname !== '/' || location.hash.startsWith('#map=')) return
  const version = pending
  pending = undefined
  try {
    if (sessionStorage.getItem(versionKey) === version) return
    sessionStorage.setItem(versionKey, version)
  } catch {
    // Without a per-tab marker a stale shell could repeatedly reload.
    return
  }
  void leavePage(location.href, { replace: true })
}

export function beginOperation() {
  operations++
  return () => { operations--; checkReload() }
}

export function setListVisible(visible: boolean) {
  onList = visible
  checkReload()
}

export function initAppUpdates() {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return
  const workers = navigator.serviceWorker
  let controlled = !!workers.controller
  const entry = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src
  async function inspect(activated: boolean) {
    const names = await caches.keys()
    const cacheName = names.find(name => name.startsWith('workbox-precache-') && name.endsWith(location.origin + '/'))
    if (!cacheName) return
    const cache = await caches.open(cacheName)
    const keys = await cache.keys()
    const shell = keys.findLast(key => new URL(key.url).pathname === '/index.html')
    if (!shell) return
    // Workbox serves the latest precached shell on navigation. A tab may
    // have missed controllerchange while it was suspended in the background.
    if (activated || entry && !keys.some(key => key.url === entry)) {
      pending = shell.url
      checkReload()
    }
  }
  workers.addEventListener('controllerchange', () => {
    const updated = controlled
    controlled = !!workers.controller
    const worker = workers.controller
    if (!worker) return
    // clientsClaim can fire before Workbox finishes removing the old shell.
    const activated = () => {
      if (worker.state === 'activated') void inspect(updated).catch(() => {})
    }
    if (worker.state === 'activating') worker.addEventListener('statechange', activated, { once: true })
    else activated()
  })
  function refresh() {
    if (!navigator.onLine || document.visibilityState !== 'visible') return
    void workers.getRegistration().then(registration => registration?.update()).catch(() => {})
    if (workers.controller) void inspect(false).catch(() => {})
    checkReload()
  }
  document.addEventListener('visibilitychange', refresh)
  window.addEventListener('online', refresh)
  window.addEventListener('pageshow', refresh)
  if (controlled) void inspect(false).catch(() => {})
}
