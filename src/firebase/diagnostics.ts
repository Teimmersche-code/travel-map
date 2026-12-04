import { onTokenChanged, type AppCheck } from 'firebase/app-check'

const key = 'travel-map:sync-diagnostics'
function readSwitch() {
  const flag = new URLSearchParams(location.search).get('diag')
  try {
    if (flag === '0') { localStorage.removeItem(key); localStorage.removeItem(key + ':events') }
    if (flag === '1') localStorage.setItem(key, '1')
    return localStorage.getItem(key) === '1'
  } catch { return flag === '1' }
}
export const diagnosticsEnabled = readSwitch()
type EventEntry = { time: number; message: string }
function previousEvents(): EventEntry[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(key + ':events') ?? '[]')
    if (Array.isArray(rows)) return rows.filter(e => typeof e?.time === 'number' && typeof e.message === 'string').slice(0, 40)
  } catch { /* Storage may be unavailable. */ }
  return []
}
type Failure = { time: number; operation: '讀取' | '寫入'; code: string; path: string }
type Lifetime = { seen: number; expires: number }
let snapshot = {
  failures: [] as Failure[], lifetimes: [] as Lifetime[], tokenFailure: undefined as { time: number; code: string } | undefined,
  events: diagnosticsEnabled ? previousEvents() : [], photoDownloads: new Map<string, number>(),
  latestPhotoUpload: undefined as { bytes: number; width: number; height: number } | undefined,
}
const listeners = new Set<() => void>()
export const getDiagnostics = () => snapshot
export function subscribeDiagnostics(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function notify() { listeners.forEach(listener => listener()) }

export function recordPhotoDownload(place: string, count: number) {
  if (!diagnosticsEnabled) return
  const photoDownloads = new Map(snapshot.photoDownloads)
  photoDownloads.set(place, (photoDownloads.get(place) ?? 0) + count)
  snapshot = { ...snapshot, photoDownloads }
  notify()
}

export function recordPhotoUpload(bytes: number, width: number, height: number) {
  if (!diagnosticsEnabled) return
  snapshot = { ...snapshot, latestPhotoUpload: { bytes, width, height } }
  notify()
}

export function recordEvent(message: string) {
  if (!diagnosticsEnabled) return
  const events = [{ time: Date.now(), message }, ...snapshot.events].slice(0, 40)
  snapshot = { ...snapshot, events }
  try { localStorage.setItem(key + ':events', JSON.stringify(events)) } catch { /* Keep in memory. */ }
  notify()
}

export function observeTokens(check: AppCheck) {
  if (!diagnosticsEnabled) return
  onTokenChanged(check, result => {
    // Keep only timestamps. Never store or display an attestation token.
    try {
      const payload = result.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
      const expires = JSON.parse(atob(payload)).exp * 1000
      if (!Number.isFinite(expires) || snapshot.lifetimes[0]?.expires === expires) return
      snapshot = { ...snapshot, lifetimes: [{ seen: Date.now(), expires }, ...snapshot.lifetimes].slice(0, 5) }
      recordEvent('App Check 已取得憑證，到期 ' + new Date(expires).toLocaleTimeString('zh-TW'))
    } catch { /* An unsuccessful exchange may return a placeholder. */ }
  }, error => {
    snapshot = { ...snapshot, tokenFailure: { time: Date.now(), code: 'code' in error ? String(error.code) : 'unknown' } }
    notify()
  })
}
export function recordFailure(operation: Failure['operation'], path: string, error: unknown) {
  if (!diagnosticsEnabled) return
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown'
  const failure = { time: Date.now(), operation, code, path: path.replace(/(\/invites\/)\S+/, '$1…') }
  snapshot = { ...snapshot, failures: [failure, ...snapshot.failures].slice(0, 20) }
  notify()
}
