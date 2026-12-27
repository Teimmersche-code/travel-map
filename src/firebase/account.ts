import { observeResult } from './operations'
import { FirebaseError } from 'firebase/app'
import {
  getRedirectResult, GoogleAuthProvider, linkWithPopup, linkWithRedirect, signInWithPopup,
  signInWithRedirect, type User,
} from 'firebase/auth'
import { collection, FieldPath, getDocsFromServer, query, updateDoc, where } from 'firebase/firestore'
import { auth, db } from './client'
import { isDatabaseClosingError, leavePage, prepareToLeave } from '../navigation'

const redirectKey = 'travel-map:google-redirect'
const redirectErrorKey = 'travel-map:google-redirect-error'
const pendingMembership = (uid: string) => 'travel-map:upgrade:' + uid

export function authError(error: unknown) {
  if (error instanceof FirebaseError) {
    switch (error.code) {
      case 'auth/credential-already-in-use':
      case 'auth/account-exists-with-different-credential':
        return '這個 Google 帳號已經綁定其他身分，請選擇另一個帳號。'
      case 'auth/popup-blocked': return '瀏覽器擋下了彈出視窗，請使用一般登入方式。'
      case 'auth/popup-closed-by-user':
      case 'auth/cancelled-popup-request': return '登入視窗已關閉，可再試一次。'
      case 'auth/network-request-failed': return '目前無法連線至 Google，請檢查網路後重試。'
      case 'auth/too-many-requests': return '嘗試次數過多，請稍後重試。'
      default: return '帳號操作未完成，請稍後再試。'
    }
  }
  return error instanceof Error ? error.message : '帳號操作未完成，請重試。'
}

// Keep unfinished upgrades across reloads. A retry skips trips already updated.
export async function finishMembershipUpgrade(user: User, signal?: AbortSignal) {
  const key = pendingMembership(user.uid)
  if (user.isAnonymous || !localStorage.getItem(key)) return
  try {
    await user.getIdToken(true)
    signal?.throwIfAborted()
    const trips = await observeResult('讀取', 'trips', getDocsFromServer(query(collection(db, 'trips'), where('memberUids', 'array-contains', user.uid))))
    if (auth.currentUser?.uid !== user.uid) return
    signal?.throwIfAborted()
    const remaining = trips.docs.filter(trip => trip.get(new FieldPath('memberAuth', user.uid)) === 'code')
    await Promise.all(remaining.filter(trip => trip.get('status') === 'active')
      .map(trip => observeResult('寫入', trip.ref.path, updateDoc(trip.ref, new FieldPath('memberAuth', user.uid), 'google'))))
    if (remaining.every(trip => trip.get('status') === 'active')) localStorage.removeItem(key)
  } catch (error) {
    if (isDatabaseClosingError(error)) throw error
    throw new Error('Google 身分已保存，行程名單尚未同步。請連網後重新開啟 App。')
  }
}

export async function googleAccount(method: 'redirect' | 'popup') {
  const user = auth.currentUser
  const provider = new GoogleAuthProvider().setCustomParameters({ prompt: 'select_account' })
  if (user?.isAnonymous) localStorage.setItem(pendingMembership(user.uid), '1')
  if (method === 'redirect') {
    sessionStorage.setItem(redirectKey, user?.uid ?? 'sign-in')
    await prepareToLeave()
    try {
      if (user?.isAnonymous) await linkWithRedirect(user, provider)
      else await signInWithRedirect(auth, provider)
    } catch (error) {
      try {
        sessionStorage.removeItem(redirectKey)
        sessionStorage.setItem(redirectErrorKey, authError(error))
      } finally {
        await leavePage(location.href, { replace: true })
      }
    }
  } else if (user?.isAnonymous) {
    const result = await linkWithPopup(user, provider)
    await finishMembershipUpgrade(result.user)
  } else {
    await signInWithPopup(auth, provider)
  }
}

export function takeRedirectError() {
  try {
    const message = sessionStorage.getItem(redirectErrorKey)
    if (message !== null) sessionStorage.removeItem(redirectErrorKey)
    return message
  } catch {
    return null
  }
}

export async function restoreAccount() {
  const pending = sessionStorage.getItem(redirectKey)
  try {
    const result = await getRedirectResult(auth)
    if (pending && !result) throw new Error('未收到 Google 登入結果，請重試，或點下方「換一種方式登入」。')
    if (pending && pending !== 'sign-in' && result?.user.uid !== pending) {
      throw new Error('傳回的帳號與原本身分不同，請重新確認登入帳號。')
    }
    await auth.authStateReady()
    if (auth.currentUser) await finishMembershipUpgrade(auth.currentUser)
  } finally {
    sessionStorage.removeItem(redirectKey)
  }
}
