let closeDatabase: () => Promise<void>
let recordEvent: (message: string) => void
let closing: Promise<boolean> | undefined
let navigating = false

export const isLeavingPage = () => closing !== undefined

export function isDatabaseClosingError(error: unknown) {
  return isLeavingPage() && error !== null && typeof error === 'object' &&
    (('code' in error && error.code === 'failed-precondition') ||
      ('message' in error && /client has already been terminated/i.test(String(error.message))))
}

async function closeBeforeLeaving() {
  const started = performance.now()
  let timer: ReturnType<typeof setTimeout> | undefined
  let result: 'closed' | 'failed' | 'timeout'
  try {
    result = await Promise.race([
      closeDatabase().then(() => 'closed' as const),
      new Promise<'timeout'>(resolve => { timer = setTimeout(() => resolve('timeout'), 3000) }),
    ])
  } catch {
    result = 'failed'
  } finally {
    clearTimeout(timer)
  }
  const elapsed = Math.round(performance.now() - started) + ' ms'
  recordEvent('離開頁面：關閉資料庫（' + (result === 'timeout' ? '逾時' : result === 'failed' ? elapsed + '／失敗' : elapsed) + '）')
  return result === 'closed'
}

export function prepareToLeave() {
  closing ??= Promise.resolve().then(closeBeforeLeaving)
  return closing
}

export async function leavePage(url: string, options?: { replace?: boolean }) {
  if (navigating) return
  navigating = true
  await prepareToLeave()
  if (!options?.replace) location.assign(url)
  // Replacing the current URL with its fragment can be a same-document navigation.
  else if (location.href.includes('#') && new URL(url, location.href).href === location.href) location.reload()
  else location.replace(url)
}

function followAppLink(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null
  if (!link || (link.target && link.target.toLowerCase() !== '_self') || link.hasAttribute('download')) return
  if (link.origin !== location.origin || link.protocol !== location.protocol) return
  if (link.pathname === location.pathname && link.search === location.search &&
      (link.hash !== location.hash || link.href.includes('#'))) return
  event.preventDefault()
  void leavePage(link.href)
}

function restoreClosedPage(event: PageTransitionEvent) {
  if (!event.persisted || !isLeavingPage()) return
  // A back/forward cache restore can resume a document whose Firestore was closed.
  navigating = false
  void leavePage(location.href, { replace: true })
}

export function initNavigation(terminate: () => Promise<void>, log: (message: string) => void) {
  closeDatabase = terminate
  recordEvent = log
  // React handles the click at the root first, including the unsaved form guard.
  document.addEventListener('click', followAppLink)
  window.addEventListener('pageshow', restoreClosedPage)
}
