import { initializeApp } from 'firebase/app'
import { browserPopupRedirectResolver, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore'
import { firebaseConfig } from './firebase-config'

const app = initializeApp(firebaseConfig)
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
