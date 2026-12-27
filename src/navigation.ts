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

type Entry = { index: number; previous?: string }
type Guard = (leave: () => void) => void
const listeners = new Set<() => void>()
const guards = new Set<Guard>()
let current: Entry
let url: string
let restoring: number | undefined
let replaying = false
const deletedTrips = new Set<string>()

export const currentUrl = () => url
export function subscribeNavigation(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function guardNavigation(guard: Guard) {
  guards.add(guard)
  return () => { guards.delete(guard) }
}

export function confirmExit(leave: () => void) {
  const guard = Array.from(guards).at(-1)
  if (guard) guard(leave)
  else leave()
}

function show(entry: Entry) {
  current = entry
  url = location.href
  window.scrollTo(0, 0)
  listeners.forEach(listener => listener())
}

export function navigate(target: string, options?: { replace?: boolean; back?: boolean }) {
  if (isLeavingPage() || restoring !== undefined) return
  const next = new URL(target, location.href)
  if (next.href === location.href) return
  if (options?.back && current.previous === next.pathname) {
    history.back()
    return
  }
  const entry = options?.replace || options?.back ? current : {
    index: current.index + 1, previous: location.pathname,
  }
  if (entry === current) history.replaceState(entry, '', next)
  else history.pushState(entry, '', next)
  show(entry)
}

export function returnAfterDeletion(id: string) {
  deletedTrips.add(id)
  if (location.pathname.startsWith('/trips/' + id + '/')) navigate('/', { replace: true })
}

function onPopState(event: PopStateEvent) {
  const entry = event.state as Entry | null
  if (restoring !== undefined) {
    // Undo the traversal before asking. A confirmed departure replays the
    // original delta, preserving both the forward stack and the form.
    const delta = restoring
    restoring = undefined
    confirmExit(() => {
      replaying = true
      history.go(delta)
    })
    return
  }
  const previous = new URL(url)
  if (previous.pathname === location.pathname && previous.search === location.search) {
    // Native fragments and MapLibre's #map= updates stay on the same screen.
    if (entry) current = entry
    else {
      current = { index: current.index + 1, previous: location.pathname }
      history.replaceState(current, '')
    }
    url = location.href
    return
  }
  if (!entry) return
  if (!replaying && guards.size && entry.index !== current.index) {
    restoring = entry.index - current.index
    history.go(-restoring)
    return
  }
  replaying = false
  const tripId = /^\/(?:trips|join)\/([^/]+)/.exec(location.pathname)?.[1]
  if (tripId && deletedTrips.has(tripId)) history.replaceState(entry, '', '/')
  show(entry)
}

function followAppLink(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null
  if (!link || (link.target && link.target.toLowerCase() !== '_self') || link.hasAttribute('download')) return
  if (link.origin !== location.origin || link.protocol !== location.protocol) return
  if (link.pathname === location.pathname && link.search === location.search &&
      (link.hash !== location.hash || link.href.includes('#'))) return
  event.preventDefault()
  const back = link.hasAttribute('data-back')
  if (back && current.previous === link.pathname) navigate(link.href, { back })
  else confirmExit(() => navigate(link.href, { back }))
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
  current = history.state ?? { index: 0 }
  history.replaceState(current, '')
  history.scrollRestoration = 'manual'
  url = location.href
  window.addEventListener('popstate', onPopState)
  document.addEventListener('click', followAppLink)
  window.addEventListener('pageshow', restoreClosedPage)
}
