import { initializeApp } from 'firebase/app'
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check'
import { browserPopupRedirectResolver, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth'
import {
  CACHE_SIZE_UNLIMITED, connectFirestoreEmulator, initializeFirestore,
  persistentLocalCache, persistentMultipleTabManager, type Firestore
} from 'firebase/firestore'
import { firebaseConfig, recaptchaEnterpriseSiteKey } from './firebase-config'

export const authDomains = [firebaseConfig.authDomain, 'travel-map-ba5ce.web.app'] as const
const authDomainKey = 'spike-auth-domain'
const selectedDomain = localStorage.getItem(authDomainKey)
const app = initializeApp({
  ...firebaseConfig,
  authDomain: selectedDomain === authDomains[1] ? authDomains[1] : authDomains[0]
})

export function changeAuthDomain(domain: typeof authDomains[number]) {
  localStorage.setItem(authDomainKey, domain)
  location.reload()
}
export const localEmulator = ['localhost', '127.0.0.1'].includes(location.hostname) &&
  new URLSearchParams(location.search).get('emulator') === '1'

const siteKey = recaptchaEnterpriseSiteKey.trim()
if (siteKey && !localEmulator) {
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(siteKey),
    isTokenAutoRefreshEnabled: true
  })
}

export const auth = initializeAuth(app, {
  persistence: indexedDBLocalPersistence, popupRedirectResolver: browserPopupRedirectResolver
})
if (localEmulator) connectAuthEmulator(auth, 'http://127.0.0.1:9099')

let firestore: Firestore | undefined
export function spikeFirestore() {
  if (!firestore) {
    firestore = initializeFirestore(app, {
      localCache: persistentLocalCache({
        cacheSizeBytes: CACHE_SIZE_UNLIMITED, tabManager: persistentMultipleTabManager()
      })
    })
    if (localEmulator) connectFirestoreEmulator(firestore, '127.0.0.1', 8080)
  }
  return firestore
}
