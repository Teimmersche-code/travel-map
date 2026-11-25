import { initializeApp } from 'firebase/app'
import { browserPopupRedirectResolver, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore'
import { firebaseConfig } from './firebase-config'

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

export const auth = initializeAuth(app, {
  persistence: indexedDBLocalPersistence, popupRedirectResolver: browserPopupRedirectResolver
})
if (localEmulator) connectAuthEmulator(auth, 'http://127.0.0.1:9099')

let firestore: Firestore | undefined
export function spikeFirestore() {
  if (!firestore) {
    firestore = getFirestore(app)
    if (localEmulator) connectFirestoreEmulator(firestore, '127.0.0.1', 8080)
  }
  return firestore
}
