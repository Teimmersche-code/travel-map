import { onLog } from 'firebase/app'
import { onTokenChanged, type AppCheck } from 'firebase/app-check'
import { setLogLevel } from 'firebase/firestore'
import { isDatabaseClosingError } from '../navigation.ts'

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
  firestoreLogCount: 0,
}
const listeners = new Set<() => void>()
export const getDiagnostics = () => snapshot
export function subscribeDiagnostics(listener: () => void) {
  if (!diagnosticsEnabled) return () => {}
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function notify() { listeners.forEach(listener => listener()) }

const firstLogs: string[] = []
const latestLogs: string[] = []
let omittedLogs = 0

export function captureFirestoreLogs() {
  if (!diagnosticsEnabled) return
  const started = performance.now()
  onLog(({ type, message }) => {
    if (type !== '@firebase/firestore') return
    const elapsed = Math.round(performance.now() - started)
    const sanitized = message.replace(/\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, '[token]')
    for (const line of sanitized.split(/\r\n|[\n\r\u2028\u2029]/)) {
      const entry = `${elapsed} ms ${line}`.slice(0, 400)
      if (firstLogs.length < 200) firstLogs.push(entry)
      else {
        if (latestLogs.length === 100) {
          latestLogs.shift()
          omittedLogs++
        }
        latestLogs.push(entry)
      }
    }
    const firestoreLogCount = firstLogs.length + latestLogs.length
    if (firestoreLogCount === snapshot.firestoreLogCount) return
    snapshot = { ...snapshot, firestoreLogCount }
    notify()
  }, { level: 'debug' })
  // Firestore filters debug messages before they reach Firebase's onLog hook.
  setLogLevel('debug')
}

export function getFirestoreLogLines() {
  return [...firstLogs, ...(omittedLogs ? [`…略去 ${omittedLogs} 行…`] : []), ...latestLogs]
}

export function startStartupDiagnostics() {
  if (!diagnosticsEnabled) return
  let lastStep = 'App 啟動'
  recordEvent('App 啟動（' + (navigator.onLine ? '線上' : '離線') + '）')
  const timers = [10, 30].map(seconds => setTimeout(() => {
    recordEvent(`啟動 ${seconds} 秒仍未收到伺服器快照（最後一步：${lastStep}）`)
  }, seconds * 1000))
  return {
    step(message: string, record = true) {
      lastStep = message
      if (record) recordEvent(message)
    },
    receivedSnapshot() {
      timers.forEach(timer => clearTimeout(timer))
      timers.length = 0
    },
  }
}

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
  if (!diagnosticsEnabled || isDatabaseClosingError(error)) return
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown'
  const failure = { time: Date.now(), operation, code, path: path.replace(/(\/invites\/)\S+/, '$1…') }
  snapshot = { ...snapshot, failures: [failure, ...snapshot.failures].slice(0, 20) }
  notify()
}
