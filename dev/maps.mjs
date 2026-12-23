import { initializeApp } from 'firebase/app'
import {
  browserPopupRedirectResolver, GoogleAuthProvider, inMemoryPersistence, initializeAuth, onAuthStateChanged,
  signInAnonymously, signInWithPopup, signOut,
} from 'firebase/auth'
import { firebaseConfig } from '../src/firebase/config.ts'

if (!import.meta.env.DEV || window.location.origin !== 'http://localhost:5173') {
  throw new Error('This page requires the local development server')
}

const worker = 'https://travel-map-shortlink.viatharos.workers.dev'
const auth = initializeAuth(initializeApp(firebaseConfig, 'maps-dev'), {
  persistence: inMemoryPersistence,
  popupRedirectResolver: browserPopupRedirectResolver,
})
const element = id => document.getElementById(id)
const account = element('account')
const output = element('request-output')
const status = element('status-output')
const loginButtons = ['google', 'anonymous', 'logout'].map(element)
const forms = ['build', 'delete'].map(element)
const startButtons = forms.map(form => form.querySelector('button'))
let lastStatusRequest = 0

element('build-request').value = JSON.stringify({
  kind: 'build', maps: [
    { name: 'luxembourg', label: '盧森堡', bbox: [6.05, 49.55, 6.20, 49.68] },
    { name: 'andorra-la-vella', label: '安道爾', bbox: [1.47, 42.48, 1.56, 42.54] },
  ],
}, null, 2)
element('delete-request').value = JSON.stringify({ kind: 'delete', names: ['andorra-la-vella', 'luxembourg'] }, null, 2)

async function callWorker(path, body) {
  const user = auth.currentUser
  const headers = new Headers()
  if (user) headers.set('Authorization', `Bearer ${await user.getIdToken()}`)
  if (body !== undefined) headers.set('Content-Type', 'application/json')
  const response = await fetch(worker + path, {
    headers, method: body !== undefined ? 'POST' : 'GET', body, cache: 'no-store',
  })
  let text = await response.text()
  try {
    text = JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    // Existing Worker errors may be plain text.
  }
  return `HTTP ${response.status}\n${text}`
}

async function refresh() {
  const request = ++lastStatusRequest
  const user = auth.currentUser
  const text = await callWorker('/maps/job').catch(() => '查詢失敗，請確認 Worker 連線與登入狀態。')
  if (request === lastStatusRequest && auth.currentUser === user) status.textContent = text
}

async function changeAccount(operation) {
  for (const button of loginButtons) button.disabled = true
  try {
    await operation()
  } catch {
    account.textContent = '登入操作失敗，請確認 Firebase 登入設定並重試。'
  } finally {
    for (const button of loginButtons) button.disabled = false
  }
}

element('google').addEventListener('click', () => {
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  void changeAccount(() => signInWithPopup(auth, provider))
})
element('anonymous').addEventListener('click', () => changeAccount(() => signInAnonymously(auth)))
element('logout').addEventListener('click', () => changeAccount(() => signOut(auth)))
element('refresh').addEventListener('click', refresh)
onAuthStateChanged(auth, user => {
  account.textContent = user ? user.isAnonymous ? '已匿名登入' : '已使用 Google 登入' : '未登入'
  output.textContent = '尚未送出'
  void refresh()
})

for (const form of forms) {
  form.addEventListener('submit', async event => {
    event.preventDefault()
    for (const button of startButtons) button.disabled = true
    const user = auth.currentUser
    const body = form.querySelector('textarea').value
    const text = await callWorker('/maps/jobs', body).catch(() => '送出失敗，請確認 Worker 連線與登入狀態。')
    if (auth.currentUser === user) output.textContent = text
    for (const button of startButtons) button.disabled = false
    void refresh()
  })
}

window.setInterval(() => {
  if (document.visibilityState === 'visible' && auth.currentUser) void refresh()
}, 30_000)
