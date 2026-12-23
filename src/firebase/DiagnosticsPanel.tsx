import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ActionButton, BottomSheet, Icon } from '../ui/controls'
import { diagnosticsEnabled, getDiagnostics, getFirestoreLogLines, subscribeDiagnostics } from './diagnostics'
import { formatDateTime } from '../ui/date-label'

const time = (value: number) => formatDateTime(new Date(value), true)
const empty = '目前沒有紀錄。'
const noToken = '尚未觀察到有效 token。'
const lifetimeText = (item: { seen: number; expires: number }) => `收到 ${time(item.seen)}，到期 ${time(item.expires)}`
const tokenFailureText = (item: { time: number; code: string }) => `最近一次換發失敗：${time(item.time)} · ${item.code}`
const failureText = (item: { time: number; operation: string; path: string; code: string }) =>
  `${time(item.time)} ${item.operation} ${item.path} · ${item.code}`
const eventText = (event: { time: number; message: string }) => `${time(event.time)} ${event.message}`

function diagnosticsText() {
  const { failures, lifetimes, tokenFailure, events } = getDiagnostics()
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone
  const logs = getFirestoreLogLines()
  return [
    '同步診斷', '', '裝置資訊',
    `navigator.userAgent: ${navigator.userAgent}`,
    `navigator.standalone: ${standalone ?? '不支援'}`,
    `display-mode: standalone: ${matchMedia('(display-mode: standalone)').matches}`,
    `navigator.onLine: ${navigator.onLine}`,
    `service worker 控制此頁: ${!!navigator.serviceWorker?.controller}`,
    '', 'App Check',
    ...(lifetimes.length ? lifetimes.map(lifetimeText) : [noToken]),
    ...(tokenFailure ? [tokenFailureText(tokenFailure)] : []),
    '', '最近的 Firestore 錯誤',
    ...(failures.length ? failures.map(failureText) : [empty]),
    '', '連線紀錄',
    ...(events.length ? [...events].reverse().map(eventText) : [empty]),
    '', 'Firestore 詳細紀錄',
    ...(logs.length ? logs : [empty]),
  ].join('\n')
}

export function DiagnosticsButton({ inSettings = false }: { inSettings?: boolean }) {
  const [open, setOpen] = useState(false)
  if (!diagnosticsEnabled) return null
  return <>
    {inSettings ? <ActionButton className="ui-text diagnostics-link" aria-haspopup="dialog"
      onClick={() => setOpen(true)}>查看診斷內容</ActionButton> :
      <ActionButton variant="icon" className="diagnostics-button" aria-label="同步診斷" title="同步診斷"
        aria-haspopup="dialog" onClick={() => setOpen(true)}><Icon name="diagnostics" /></ActionButton>}
    {open && <BottomSheet title="同步診斷" close={() => setOpen(false)}><DiagnosticsPanel /></BottomSheet>}
  </>
}

function DiagnosticsPanel() {
  const { failures, lifetimes, tokenFailure, events, photoDownloads, latestPhotoUpload, firestoreLogCount } =
    useSyncExternalStore(subscribeDiagnostics, getDiagnostics)
  const [copied, setCopied] = useState(false)
  const [fallback, setFallback] = useState<{ text: string }>()
  const fallbackInput = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const input = fallbackInput.current
    if (fallback && input) {
      input.focus()
      input.select()
      input.setSelectionRange(0, fallback.text.length)
    }
  }, [fallback])
  async function copyDiagnostics() {
    const text = diagnosticsText()
    try {
      await navigator.clipboard.writeText(text)
      setFallback(undefined)
      setCopied(true)
    } catch {
      setCopied(false)
      setFallback({ text })
    }
  }
  return <section className="diagnostics">
    <ActionButton onClick={() => void copyDiagnostics()}>複製診斷內容</ActionButton>
    {copied && <p role="status">已複製診斷內容。</p>}
    {fallback && <>
      <p role="status">請手動複製下方已全選的診斷內容。</p>
      <textarea ref={fallbackInput} aria-label="診斷內容" rows={8} value={fallback.text} readOnly />
    </>}
    <p className="ui-fine-print">Firestore 詳細紀錄 {firestoreLogCount} 行（只包含在複製內容中）</p>
    <p className="ui-fine-print">{failures.length} 筆錯誤</p>
    {photoDownloads.size > 0 && <><h2>自伺服器收到的照片文件數（本次開啟）</h2>
      <ul>{Array.from(photoDownloads, ([place, count]) => <li key={place}>{place} · {count} 張</li>)}</ul></>}
    {latestPhotoUpload && <p>最近一次上傳：{latestPhotoUpload.bytes.toLocaleString('zh-TW')} bytes · {latestPhotoUpload.width} × {latestPhotoUpload.height} px · APP1／APP13 區段：無</p>}
    <h2>App Check</h2>
    {lifetimes.length ? <ul>{lifetimes.map(item => <li key={item.expires}>{lifetimeText(item)}</li>)}</ul> : <p>{noToken}</p>}
    {tokenFailure && <p>{tokenFailureText(tokenFailure)}</p>}
    <h2>最近的 Firestore 錯誤</h2>
    {failures.length ? <ol>{failures.map((item, index) => <li key={index}>{failureText(item)}</li>)}</ol> : <p>{empty}</p>}
    <h2>連線紀錄</h2><ol>{events.map((event, index) =>
      <li key={index}>{eventText(event)}</li>)}</ol>
  </section>
}
