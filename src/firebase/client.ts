import { observeTokens } from './diagnostics'
import { initializeApp } from 'firebase/app'
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check'
import {
  browserPopupRedirectResolver, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth,
} from 'firebase/auth'
import {
  CACHE_SIZE_UNLIMITED, connectFirestoreEmulator, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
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

if (!useEmulators) {
  const check = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(recaptchaEnterpriseSiteKey),
    isTokenAutoRefreshEnabled: true,
  })
  observeTokens(check)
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
