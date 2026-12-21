import { onSnapshot, type Query, type QuerySnapshot, type SnapshotMetadata } from 'firebase/firestore'
import { onNetworkReady, receivedServerSnapshot } from './client'
import { recordFailure } from './diagnostics'
import { retryDelay } from './reconnect'
import { trackServerReadiness } from './server-readiness'
import { isLeavingPage } from '../navigation'

type Snapshot = { metadata: SnapshotMetadata }
type Listener<T> = (next: (value: T) => void, fail: (error: unknown) => void) => () => void

// An onSnapshot error terminates that listener. Keep the last usable UI
// state, then attach a new listener after backoff or a validated reconnect.
export function watchSnapshots<T extends Snapshot>(
  path: string, listen: Listener<T>, receive: (value: T) => void,
  status: (retrying: boolean) => void, access?: { missing: (value: T) => boolean; verify: () => Promise<boolean>; lost: () => void },
) {
  let attempt = 0
  let failed = false
  let generation = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let unsubscribe: (() => void) | undefined
  const ready = trackServerReadiness(path)
  function attach() {
    clearTimeout(timer)
    if (isLeavingPage()) return
    const current = ++generation
    unsubscribe?.()
    ready(false)
    async function recover(checkAccess: boolean) {
      if (generation !== current || isLeavingPage()) return
      failed = true
      status(true)
      if (access && checkAccess && navigator.onLine) {
        try {
          const missing = await access.verify()
          if (generation !== current || isLeavingPage()) return
          if (missing) {
            failed = false
            access.lost()
            return
          }
        } catch (reason) {
          if (generation !== current || isLeavingPage()) return
          recordFailure('讀取', path, reason)
        }
      }
      if (navigator.onLine) timer = setTimeout(attach, retryDelay(attempt++))
    }
    unsubscribe = listen(value => {
      if (generation !== current || isLeavingPage()) return
      if (!value.metadata.fromCache) {
        receivedServerSnapshot()
        if (!value.metadata.hasPendingWrites && access?.missing(value)) {
          ready(false)
          unsubscribe?.()
          void recover(true)
          return
        }
        attempt = 0
        failed = false
        status(false)
      } else if (failed && !value.metadata.hasPendingWrites) return
      receive(value)
      ready(!value.metadata.fromCache && !value.metadata.hasPendingWrites)
    }, error => {
      if (generation !== current || isLeavingPage()) return
      ready(false)
      recordFailure('讀取', path, error)
      void recover((error as {code?: string})?.code === 'permission-denied')
    })
  }
  const stopReady = onNetworkReady(() => { if (failed) attach() })
  attach()
  return () => { ++generation; clearTimeout(timer); unsubscribe?.(); stopReady(); ready(false) }
}

export function watchQuery(
  target: Query, path: string, receive: (value: QuerySnapshot) => void, status: (retrying: boolean) => void,
) {
  return watchSnapshots<QuerySnapshot>(path, (next, fail) =>
    onSnapshot(target, { includeMetadataChanges: true }, next, fail), receive, status)
}
