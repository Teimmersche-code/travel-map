import { onTokenChanged, type AppCheck } from 'firebase/app-check'

export const diagnosticsEnabled = new URLSearchParams(location.search).get('diag') === '1'
type Failure = { time: number; operation: '讀取' | '寫入'; code: string; path: string }
type Lifetime = { seen: number; expires: number }
let snapshot = { failures: [] as Failure[], lifetimes: [] as Lifetime[], tokenFailure: undefined as { time: number; code: string } | undefined }
const listeners = new Set<() => void>()
export const getDiagnostics = () => snapshot
export function subscribeDiagnostics(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function notify() { listeners.forEach(listener => listener()) }

export function observeTokens(check: AppCheck) {
  if (!diagnosticsEnabled) return
  onTokenChanged(check, result => {
    // Keep only timestamps. Never store or display an attestation token.
    try {
      const payload = result.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
      const expires = JSON.parse(atob(payload)).exp * 1000
      if (!Number.isFinite(expires) || snapshot.lifetimes[0]?.expires === expires) return
      snapshot = { ...snapshot, lifetimes: [{ seen: Date.now(), expires }, ...snapshot.lifetimes].slice(0, 5) }
      notify()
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
export function onReadError(path: string, handler: () => void) {
  return (error: unknown) => { recordFailure('讀取', path, error); handler() }
}
export function observeResult<T>(operation: Failure['operation'], path: string, result: Promise<T>) {
  if (!diagnosticsEnabled) return result
  return result.catch(error => { recordFailure(operation, path, error); throw error })
}
