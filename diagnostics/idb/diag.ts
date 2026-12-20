import { initializeApp, SDK_VERSION } from 'firebase/app'
import {
  CACHE_SIZE_UNLIMITED, disableNetwork, doc, getDocFromCache, initializeFirestore,
  memoryLocalCache, persistentLocalCache, persistentMultipleTabManager,
  persistentSingleTabManager, setDoc, setLogLevel,
} from 'firebase/firestore'
import './diag.css'

const environment = document.querySelector<HTMLUListElement>('#environment')!
const startButton = document.querySelector<HTMLButtonElement>('#start')!
const copyButton = document.querySelector<HTMLButtonElement>('#copy')!
const copyStatus = document.querySelector<HTMLParagraphElement>('#copy-status')!
const copyFallback = document.querySelector<HTMLTextAreaElement>('#copy-fallback')!
const results = document.querySelector<HTMLDivElement>('#results')!

const databaseName = 'diag-raw'
const firebaseConfig = { apiKey: 'diag', appId: 'diag', projectId: 'demo-idb-diag' }
const deadlineMs = 10_000
const firestoreLogs: string[] = []
let testStarted = 0
let currentStep = ''
let currentLog: HTMLPreElement | undefined

function describeError(error: unknown) {
  return error instanceof Error ? `${error.name}：${error.message}` : String(error)
}

function environmentRow(label: string, value: string) {
  const row = environment.appendChild(document.createElement('li'))
  const update = (next: string) => { row.textContent = `${label}：${next}` }
  update(value)
  return update
}

function storageRow<T>(label: string, read: (() => Promise<T>) | undefined, format: (value: T) => string) {
  const update = environmentRow(label, read ? '查詢中…' : '不支援')
  if (read) void Promise.resolve().then(read).then(value => update(format(value))).catch(error => update(describeError(error)))
}

function firestoreKeyCount() {
  try {
    return String(Object.keys(localStorage).filter(key => key.startsWith('firestore_')).length)
  } catch (error) {
    return describeError(error)
  }
}

const yesNo = (value: boolean) => value ? '是' : '否'
const formatMb = (bytes?: number) => bytes === undefined ? '未知' : `${(bytes / 1_000_000).toFixed(2)} MB`
const updateTime = environmentRow('測試時間', '尚未開始')
environmentRow('navigator.userAgent', navigator.userAgent)
const standalone = (navigator as Navigator & { standalone?: boolean }).standalone
environmentRow('navigator.standalone', standalone === undefined ? '不支援' : String(standalone))
environmentRow('display-mode: standalone', String(matchMedia('(display-mode: standalone)').matches))
environmentRow('navigator.onLine', String(navigator.onLine))
storageRow('navigator.storage.persisted()', navigator.storage?.persisted?.bind(navigator.storage), yesNo)
storageRow('儲存空間（已用／配額）', navigator.storage?.estimate?.bind(navigator.storage),
  ({ usage, quota }) => `${formatMb(usage)}／${formatMb(quota)}`)
environmentRow('Service worker 控制此頁', yesNo(Boolean(navigator.serviceWorker?.controller)))
environmentRow('Firebase SDK_VERSION', SDK_VERSION)
environmentRow('localStorage 的 firestore_ 鍵數', firestoreKeyCount())

type Note = (message: string) => void

function section(title: string, showLogs = false) {
  const container = results.appendChild(document.createElement('section'))
  container.appendChild(document.createElement('h2')).textContent = title
  const steps = container.appendChild(document.createElement('div'))
  if (showLogs) {
    const details = container.appendChild(document.createElement('details'))
    details.appendChild(document.createElement('summary')).textContent = 'Firestore 詳細紀錄'
    currentLog = details.appendChild(document.createElement('pre'))
  }
  return steps
}

function runStep<T>(parent: HTMLElement, name: string, perform: (note: Note) => T | Promise<T>) {
  currentStep = `${parent.previousElementSibling!.textContent}／${name}`
  const row = parent.appendChild(document.createElement('div'))
  const line = row.appendChild(document.createElement('div'))
  line.className = 'step-result'
  line.textContent = `${name}　執行中…`
  const note: Note = message => {
    const eventLine = row.appendChild(document.createElement('div'))
    eventLine.className = 'step-note'
    eventLine.textContent = message
  }
  const started = performance.now()
  let timedOut = false
  const operation = Promise.resolve().then(() => perform(note))
  const finished = new Promise<void>(resolve => {
    const timer = window.setTimeout(() => {
      timedOut = true
      line.textContent = `${name}　⏱ 10 秒內無回應`
      resolve()
    }, deadlineMs)
    function settle(result: string, lateResult: string) {
      window.clearTimeout(timer)
      line.textContent = timedOut ? `${line.textContent}${lateResult}` : `${name}　${result}`
      resolve()
    }
    void operation.then(() => {
      const elapsed = performance.now() - started
      settle(`✅ 完成（${Math.round(elapsed)} ms）`, `（第 ${(elapsed / 1000).toFixed(1)} 秒才完成）`)
    }, error => {
      const elapsed = performance.now() - started
      const detail = describeError(error)
      settle(`❌ ${detail}`, `（第 ${(elapsed / 1000).toFixed(1)} 秒失敗：${detail}）`)
    })
  })
  return { operation, finished }
}

function observeOpenRequest<T>(request: IDBOpenDBRequest, note: Note, result: () => T) {
  return new Promise<T>((resolve, reject) => {
    request.onblocked = () => note('onblocked：等待其他連線關閉')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(result())
  })
}

function deleteRawDatabase(note: Note) {
  return observeOpenRequest(indexedDB.deleteDatabase(databaseName), note, () => undefined)
}

function openRawDatabase(note: Note) {
  const request = indexedDB.open(databaseName, 1)
  request.onupgradeneeded = () => {
    note('onupgradeneeded：建立 kv')
    request.result.createObjectStore('kv')
  }
  return observeOpenRequest(request, note, () => {
    const db = request.result
    db.onversionchange = event => {
      note(`onversionchange：${event.oldVersion} → ${event.newVersion ?? '刪除'}`)
      db.close()
    }
    return db
  })
}

function rawTransaction<T>(db: IDBDatabase, mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction('kv', mode)
    const request = action(transaction.objectStore('kv'))
    transaction.onabort = () => reject(transaction.error ?? new DOMException('交易中止', 'AbortError'))
    transaction.oncomplete = () => resolve(request.result)
  })
}

async function runRawProbe() {
  const steps = section('① 基本 IndexedDB')
  await runStep(steps, '刪除上次的 diag-raw', deleteRawDatabase).finished
  const opened = runStep(steps, '開啟 diag-raw', openRawDatabase)
  await opened.finished
  const value = Date.now()
  await runStep(steps, '寫入測試值', async () => {
    await rawTransaction(await opened.operation, 'readwrite', store => store.put(value, 'probe'))
  }).finished
  await runStep(steps, '讀回測試值', async () => {
    const stored = await rawTransaction(await opened.operation, 'readonly', store => store.get('probe'))
    if (stored !== value) throw new Error(`預期 ${value}，讀到 ${stored}`)
  }).finished
  await runStep(steps, '關閉並刪除 diag-raw', async note => {
    const db = await opened.operation.catch(() => undefined)
    db?.close()
    await deleteRawDatabase(note)
  }).finished
}

async function listDatabases(note: Note) {
  if (typeof window.indexedDB?.databases !== 'function') {
    note('不支援')
    return
  }
  const databases = await indexedDB.databases()
  if (databases.length === 0) note('沒有資料庫')
  for (const { name, version } of databases) note(`${name ?? '未命名'}（版本 ${version ?? '未知'}）`)
}

function captureFirestoreLogs() {
  for (const level of ['debug', 'log', 'info', 'warn', 'error'] as const) {
    const original = console[level].bind(console)
    console[level] = (...args: unknown[]) => {
      original(...args)
      const label = `${Math.round(performance.now() - testStarted)} ms [${currentStep}] ${level}`
      const content = args.map(arg => {
        if (arg instanceof Error) return arg.stack ?? describeError(arg)
        try { return typeof arg === 'string' ? arg : JSON.stringify(arg) ?? String(arg) }
        catch { return String(arg) }
      }).join(' ')
      const lines = content.split(/\r?\n/).map(line => `${label} ${line}`)
      firestoreLogs.push(...lines)
      currentLog?.append(`${lines.join('\n')}\n`)
    }
  }
  setLogLevel('debug')
}

async function runFirestoreProbe(title: string, mode: 'memory' | 'multi' | 'single') {
  const steps = section(title, true)
  const offline = runStep(steps, '停用網路', async () => {
    const app = initializeApp(firebaseConfig, `diag-${mode}`)
    const localCache = mode === 'memory' ? memoryLocalCache() : persistentLocalCache({
      cacheSizeBytes: CACHE_SIZE_UNLIMITED,
      tabManager: mode === 'multi' ? persistentMultipleTabManager() : persistentSingleTabManager(undefined),
    })
    const db = initializeFirestore(app, { localCache })
    await disableNetwork(db)
    return db
  })
  await offline.finished
  if (mode !== 'memory') {
    await runStep(steps, '寫入並從快取讀回', async () => {
      // A timed-out or rejected disableNetwork must not let a write reach the backend.
      const db = await offline.operation
      const probe = doc(db, 'diag', 'probe')
      const at = Date.now()
      void setDoc(probe, { at }).catch(error => console.error('寫入診斷文件失敗', error))
      const snapshot = await getDocFromCache(probe)
      if (snapshot.data()?.at !== at) throw new Error(`預期 ${at}，讀到 ${snapshot.data()?.at}`)
    }).finished
  }
}

startButton.addEventListener('click', async () => {
  if (testStarted) {
    location.reload()
    return
  }
  startButton.disabled = true
  testStarted = performance.now()
  updateTime(new Date().toLocaleString('zh-TW', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }))
  await runRawProbe()
  await runStep(section('② 列出資料庫（開始時）'), '列出資料庫', listDatabases).finished

  captureFirestoreLogs()
  await runFirestoreProbe('③ Firestore 記憶體快取', 'memory')
  await runFirestoreProbe('④a Firestore 多分頁持久化', 'multi')
  await runFirestoreProbe('④b Firestore 單一分頁持久化', 'single')
  currentLog = undefined
  await runStep(section('⑤ 列出資料庫（結束時）'), '列出資料庫', listDatabases).finished
  currentStep = '測試結束後'
  startButton.textContent = '重新整理再測一次'
  startButton.disabled = false
  copyButton.disabled = false
})

copyButton.addEventListener('click', async () => {
  const text = [
    'IDB 診斷', '', '環境資訊', ...Array.from(environment.children, row => row.textContent), '',
    ...Array.from(results.querySelectorAll('h2, .step-result, .step-note'), node => node.textContent), '',
    'Firestore 詳細紀錄', ...firestoreLogs,
  ].join('\n')
  copyStatus.hidden = false
  try {
    await navigator.clipboard.writeText(text)
    copyStatus.textContent = '已複製結果'
    copyFallback.hidden = true
  } catch {
    copyStatus.textContent = '請手動複製下方已全選的結果'
    copyFallback.value = text
    copyFallback.hidden = false
    copyFallback.focus()
    copyFallback.select()
    copyFallback.setSelectionRange(0, text.length)
  }
})
