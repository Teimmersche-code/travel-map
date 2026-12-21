import { captureFirestoreLogs, diagnosticsEnabled, observeTokens, recordEvent, startStartupDiagnostics } from './diagnostics'
import { createAppCheckExchange, withAppCheckDeadline } from './app-check'
import { createDatabaseStartup } from './database-startup'
import { createReconnect } from './reconnect'
import { isLeavingPage } from '../navigation'
import { initializeApp } from 'firebase/app'
import { CustomProvider, getToken, initializeAppCheck } from 'firebase/app-check'
import {
  browserPopupRedirectResolver, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth, onIdTokenChanged,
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
captureFirestoreLogs()
const startup = startStartupDiagnostics()
const app = initializeApp(useEmulators
  ? { ...firebaseConfig, projectId: 'demo-travel-map' }
  : firebaseConfig)

const check = useEmulators ? undefined : initializeAppCheck(app, {
  provider: new CustomProvider({ getToken: createAppCheckExchange(firebaseConfig, recaptchaEnterpriseSiteKey, recordEvent) }),
  isTokenAutoRefreshEnabled: true,
})
if (check) observeTokens(check)
const tokenConfirmed = 'App Check 已確認憑證有效'
export async function ensureAppCheck(force = false) {
  if (check) {
    // Also bound SDK work outside the exchange, such as the IndexedDB lookup.
    await withAppCheckDeadline(() => getToken(check, force), 17_000, () => recordEvent('App Check 確認憑證逾時'))
    recordEvent(force ? 'App Check 已換發憑證' : tokenConfirmed)
  }
}

export const auth = initializeAuth(app, {
  persistence: indexedDBLocalPersistence,
  popupRedirectResolver: browserPopupRedirectResolver,
})
if (useEmulators) connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
if (diagnosticsEnabled) {
  onIdTokenChanged(auth, user => recordEvent('登入狀態已讀出：' + (user ? user.isAnonymous ? '訪客' : '帳號' : '未登入')))
  void auth.authStateReady().then(() => recordEvent('登入初始化完成'))
}

export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ cacheSizeBytes: CACHE_SIZE_UNLIMITED, tabManager: persistentMultipleTabManager() }),
})
if (useEmulators) connectFirestoreEmulator(db, '127.0.0.1', 8080)
export const databaseStartup = createDatabaseStartup()

const readyListeners = new Set<() => void>()
let awaitingServer = true
export function receivedServerSnapshot() {
  startup?.receivedSnapshot()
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
  leaving: isLeavingPage,
  pause: () => databaseStartup.watch(() => disableNetwork(db)),
  token: () => ensureAppCheck(),
  resume: () => { awaitingServer = true; return enableNetwork(db) },
  ready: () => { readyListeners.forEach(fn => fn()) },
  failed: error => recordEvent('重連失敗 ' + (error instanceof Object && 'code' in error ? error.code : 'unknown')),
  step: startup && ((step, completed) => {
    if (step === 'token') {
      if (!completed) startup.step('確認憑證：開始')
      else if (check) startup.step(tokenConfirmed, false)
      else startup.step('確認憑證：完成（Emulator 略過 App Check）')
    } else {
      startup.step((step === 'pause' ? '暫停連線：' : '恢復連線：') + (completed ? '完成' : '開始'))
    }
  }),
  aborted: startup && (reason => startup.step('重連中止：' + (reason === 'offline' ? '離線' : '已被新的重連取代'))),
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
void reconnect()
