import { initializeApp, SDK_VERSION } from 'firebase/app'
import {
  CACHE_SIZE_UNLIMITED, disableNetwork, doc, getDocFromCache, initializeFirestore,
  persistentLocalCache, persistentMultipleTabManager, setDoc, setLogLevel, terminate,
} from 'firebase/firestore'
import '../idb/diag.css'
import './diag.css'

type LoadRecord = {
  number: number
  time: number
  from: string
  previousClose: string
  worker: boolean
  offline: string
  probe: string
}

type Outcome =
  | { kind: 'done'; ms: number }
  | { kind: 'error'; ms: number; detail: string }
  | { kind: 'timeout' }

const historyKey = 'diag-nav-history'
const closeKey = 'diag-nav-close'
const deadlineMs = 10_000
const historyBody = document.querySelector<HTMLTableSectionElement>('#history')!
const logView = document.querySelector<HTMLPreElement>('#firestore-log')!
const actionStatus = document.querySelector<HTMLParagraphElement>('#action-status')!
const storageStatus = document.querySelector<HTMLParagraphElement>('#storage-status')!
const copyFallback = document.querySelector<HTMLTextAreaElement>('#copy-fallback')!
const closeButton = document.querySelector<HTMLButtonElement>('#close')!
const workerButton = document.querySelector<HTMLButtonElement>('#worker')!
const yesNo = (value: boolean) => value ? '是' : '否'
const localTime = new Intl.DateTimeFormat('zh-TW', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
  minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

function describeError(error: unknown) {
  return error instanceof Error ? `${error.name}：${error.message}` : String(error)
}

function showStatus(element: HTMLElement, message: string) {
  element.textContent = message
  element.hidden = false
}

function readStorage<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback
  } catch (error) {
    showStatus(storageStatus, `無法讀取本機紀錄：${describeError(error)}`)
    return fallback
  }
}

function writeStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch (error) {
    showStatus(storageStatus, `無法儲存本機紀錄：${describeError(error)}`)
    return false
  }
}

const arrival = new URLSearchParams(location.search)
const via = arrival.get('via')
const previousClose = via === 'close'
  ? readStorage<{ t: string; result: string } | null>(closeKey, null)
  : null
let records = readStorage<LoadRecord[]>(historyKey, [])
const current: LoadRecord = {
  number: (records[0]?.number ?? 0) + 1,
  time: Math.round(performance.timeOrigin),
  from: via === 'direct' ? '直接跳頁' : via === 'close' ? '先關資料庫再跳頁' : '直接打開',
  previousClose: previousClose?.t === arrival.get('t') ? previousClose.result : '—',
  worker: Boolean(navigator.serviceWorker?.controller),
  offline: '執行中…',
  probe: '等待步驟 3…',
}
records = [current, ...records].slice(0, 30)
let historySaved = writeStorage(historyKey, records)

function renderHistory() {
  historyBody.replaceChildren()
  if (!records.length) {
    const cell = historyBody.insertRow().insertCell()
    cell.colSpan = 3
    cell.textContent = '尚無紀錄'
  }
  for (const record of records) {
    const row = historyBody.insertRow()
    const load = row.insertCell()
    load.appendChild(document.createElement('strong')).textContent = `#${record.number} ${record.from}`
    const time = load.appendChild(document.createElement('div'))
    time.className = 'load-time'
    time.textContent = localTime.format(record.time)
    if (record.from === '先關資料庫再跳頁') {
      load.appendChild(document.createElement('div')).textContent = `上一頁關閉：${record.previousClose}`
    }
    const results = row.insertCell()
    for (const [step, result] of [[3, record.offline], [4, record.probe]]) {
      const line = results.appendChild(document.createElement('p'))
      line.className = 'result'
      line.textContent = `${step}　${result}`
    }
    row.insertCell().textContent = yesNo(record.worker)
  }
}

function updateStep(step: 'offline' | 'probe', result: string) {
  current[step] = result
  if (historySaved) records = readStorage(historyKey, [])
  const index = records.findIndex(record => record.number === current.number && record.time === current.time)
  if (index !== -1) {
    records[index] = current
    historySaved = writeStorage(historyKey, records)
  }
  renderHistory()
}

function timed(operation: Promise<unknown>, report: (outcome: Outcome, late: boolean) => void) {
  const started = performance.now()
  return new Promise<void>(resolve => {
    let timedOut = false
    const timer = window.setTimeout(() => {
      timedOut = true
      report({ kind: 'timeout' }, false)
      resolve()
    }, deadlineMs)
    function settle(outcome: Outcome) {
      window.clearTimeout(timer)
      report(outcome, timedOut)
      resolve()
    }
    void operation.then(
      () => settle({ kind: 'done', ms: performance.now() - started }),
      error => settle({ kind: 'error', ms: performance.now() - started, detail: describeError(error) }),
    )
  })
}

const timeoutResult = '⏱ 10 秒內無回應'
function stepResult(outcome: Outcome, late: boolean) {
  if (outcome.kind === 'timeout') return timeoutResult
  if (late) {
    const seconds = (outcome.ms / 1000).toFixed(1)
    return outcome.kind === 'done'
      ? `${timeoutResult}（第 ${seconds} 秒才完成）`
      : `${timeoutResult}（第 ${seconds} 秒失敗：${outcome.detail}）`
  }
  return outcome.kind === 'done' ? `✅ 完成（${Math.round(outcome.ms)} ms）` : `❌ ${outcome.detail}`
}

for (const level of ['debug', 'log', 'info', 'warn', 'error'] as const) {
  const original = console[level].bind(console)
  console[level] = (...args: unknown[]) => {
    original(...args)
    const content = args.map(arg => {
      if (arg instanceof Error) return arg.stack ?? describeError(arg)
      try { return typeof arg === 'string' ? arg : JSON.stringify(arg) ?? String(arg) }
      catch { return String(arg) }
    }).join(' ')
    const prefix = `${Math.round(performance.now())} ms [${level}]`
    logView.append(content.split(/\r?\n/).map(line => `${prefix} ${line}`).join('\n') + '\n')
  }
}
setLogLevel('debug')

const database = Promise.resolve().then(() => {
  const app = initializeApp({ apiKey: 'diag', appId: 'diag', projectId: 'demo-nav-diag' })
  return initializeFirestore(app, {
    localCache: persistentLocalCache({
      cacheSizeBytes: CACHE_SIZE_UNLIMITED,
      tabManager: persistentMultipleTabManager(),
    }),
  })
})

async function runProbe() {
  const offline = database.then(async db => {
    await disableNetwork(db)
    return db
  })
  await timed(offline, (outcome, late) => updateStep('offline', stepResult(outcome, late)))
  updateStep('probe', '執行中…')
  const probe = offline.then(async db => {
    // Keep the write behind disableNetwork even if the diagnostic timer expires.
    const ref = doc(db, 'diag', 'probe')
    const at = Date.now()
    void setDoc(ref, { at }).catch(error => console.error('寫入診斷文件失敗', error))
    const snapshot = await getDocFromCache(ref)
    if (snapshot.data()?.at !== at) throw new Error(`預期 ${at}，讀到 ${snapshot.data()?.at}`)
  })
  await timed(probe, (outcome, late) => updateStep('probe', stepResult(outcome, late)))
}

document.querySelector('#direct')!.addEventListener('click', () => {
  location.assign('/?via=direct&t=' + Date.now())
})

closeButton.addEventListener('click', () => {
  closeButton.disabled = true
  showStatus(actionStatus, '正在關閉資料庫…')
  void timed(database.then(db => terminate(db)), (outcome, late) => {
    if (late) return
    const result = outcome.kind === 'done' ? `✅ ${Math.round(outcome.ms)} ms`
      : outcome.kind === 'error' ? `❌ ${outcome.detail}` : '⏱ 逾時'
    const t = String(Date.now())
    writeStorage(closeKey, { t, result })
    location.assign('/?via=close&t=' + t)
  })
})

const worker = navigator.serviceWorker
let workerInstalled = false
function updateWorkerButton(installed: boolean) {
  workerInstalled = installed
  workerButton.textContent = installed ? '移除 service worker' : '安裝 service worker'
}

if (worker) {
  void worker.getRegistration().then(registration => updateWorkerButton(Boolean(registration)))
    .catch(error => showStatus(actionStatus, describeError(error)))
}
workerButton.addEventListener('click', async () => {
  if (!worker) {
    showStatus(actionStatus, '此瀏覽器不支援 service worker')
    return
  }
  workerButton.disabled = true
  try {
    if (workerInstalled) {
      const registrations = await worker.getRegistrations()
      await Promise.all(registrations.map(registration => registration.unregister()))
      await Promise.all((await caches.keys()).map(key => caches.delete(key)))
      updateWorkerButton(false)
      showStatus(actionStatus, '已移除 service worker 並清空快取，請重新整理頁面。')
    } else {
      await worker.register('/sw.js')
      await worker.ready
      updateWorkerButton(true)
      showStatus(actionStatus, '已安裝，請按「直接跳頁」讓下一頁由 service worker 提供')
    }
  } catch (error) {
    showStatus(actionStatus, describeError(error))
  } finally {
    workerButton.disabled = false
  }
})

document.querySelector('#copy')!.addEventListener('click', async () => {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone
  const report = [
    '換頁診斷', '', '環境資訊',
    `navigator.userAgent：${navigator.userAgent}`,
    `navigator.standalone：${standalone ?? '不支援'}`,
    `display-mode: standalone：${matchMedia('(display-mode: standalone)').matches}`,
    `navigator.onLine：${navigator.onLine}`,
    `Firebase SDK_VERSION：${SDK_VERSION}`, '',
    '跨頁紀錄',
    '載入\t當地時間\t來源\t上一頁關閉\tSW 控制\t3 停用網路\t4 寫入並讀回',
    ...records.map(record => [
      `#${record.number}`, localTime.format(record.time), record.from, record.previousClose,
      yesNo(record.worker), record.offline, record.probe,
    ].join('\t')),
    '', '本次載入的 Firestore 紀錄', logView.textContent.trimEnd(),
  ].join('\n')
  try {
    await navigator.clipboard.writeText(report)
    copyFallback.hidden = true
    showStatus(actionStatus, '已複製結果')
  } catch {
    showStatus(actionStatus, '請手動複製下方已全選的結果')
    copyFallback.value = report
    copyFallback.hidden = false
    copyFallback.focus()
    copyFallback.select()
    copyFallback.setSelectionRange(0, report.length)
  }
})

document.querySelector('#clear')!.addEventListener('click', () => {
  try {
    localStorage.removeItem(historyKey)
    records = []
    renderHistory()
    showStatus(actionStatus, '已清除紀錄')
  } catch (error) {
    showStatus(storageStatus, `無法清除本機紀錄：${describeError(error)}`)
  }
})

renderHistory()
void runProbe()
