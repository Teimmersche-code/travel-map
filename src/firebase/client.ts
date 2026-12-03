import { observeTokens, recordEvent } from './diagnostics'
import { createAppCheckExchange, withAppCheckDeadline } from './app-check'
import { createReconnect } from './reconnect'
import { initializeApp } from 'firebase/app'
import { CustomProvider, getToken, initializeAppCheck } from 'firebase/app-check'
import {
  browserPopupRedirectResolver, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth,
} from 'firebase/auth'
import {
  CACHE_SIZE_UNLIMITED, connectFirestoreEmulator, disableNetwork, enableNetwork, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
} from 'firebase/firestore'
import { firebaseConfig, recaptchaEnterpriseSiteKey } from './config'

const productionOrigins = [
  'https://travel-map-ba5ce.web.app',
  'https://travel-map-ba5ce.firebaseapp.com',
]
const useEmulators = import.meta.env.DEV || !productionOrigins.includes(location.origin)
const app = initializeApp(useEmulators
  ? { ...firebaseConfig, projectId: 'demo-travel-map' }
  : firebaseConfig)

const check = useEmulators ? undefined : initializeAppCheck(app, {
  provider: new CustomProvider({ getToken: createAppCheckExchange(firebaseConfig, recaptchaEnterpriseSiteKey, recordEvent) }),
  isTokenAutoRefreshEnabled: true,
})
if (check) observeTokens(check)
export async function ensureAppCheck(force = false) {
  if (check) {
    // Also bound SDK work outside the exchange, such as the IndexedDB lookup.
    await withAppCheckDeadline(() => getToken(check, force), 17_000, () => recordEvent('App Check 確認憑證逾時'))
    recordEvent(force ? 'App Check 已換發憑證' : 'App Check 已確認憑證有效')
  }
}

export const auth = initializeAuth(app, {
  persistence: indexedDBLocalPersistence,
  popupRedirectResolver: browserPopupRedirectResolver,
})
if (useEmulators) connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })

export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ cacheSizeBytes: CACHE_SIZE_UNLIMITED, tabManager: persistentMultipleTabManager() }),
})
if (useEmulators) connectFirestoreEmulator(db, '127.0.0.1', 8080)

const readyListeners = new Set<() => void>()
let awaitingServer = true
export function receivedServerSnapshot() {
  if (!awaitingServer) return
  awaitingServer = false
  recordEvent('Firestore 已收到伺服器快照')
}
export function onNetworkReady(listener: () => void) {
  readyListeners.add(listener)
  return () => { readyListeners.delete(listener) }
}
const reconnect = createReconnect({
  online: () => navigator.onLine,
  pause: () => disableNetwork(db),
  token: () => ensureAppCheck(),
  resume: () => { awaitingServer = true; return enableNetwork(db) },
  ready: () => { readyListeners.forEach(fn => fn()) },
  failed: error => recordEvent('重連失敗 ' + (error instanceof Object && 'code' in error ? error.code : 'unknown')),
})
function connectionChanged(event: Event) {
  recordEvent(event.type)
  void reconnect()
}
window.addEventListener('online', connectionChanged)
window.addEventListener('offline', connectionChanged)
document.addEventListener('visibilitychange', () => {
  recordEvent('visibilitychange ' + document.visibilityState)
  if (document.visibilityState === 'visible') void reconnect()
})
recordEvent('App 啟動（' + (navigator.onLine ? '線上' : '離線') + '）')
void reconnect()
