import { useState, useSyncExternalStore } from 'react'
import { ActionButton, BottomSheet, Icon } from '../ui/controls'
import { diagnosticsEnabled, getDiagnostics, subscribeDiagnostics } from './diagnostics'
import { formatDateTime } from '../ui/date-label'

const time = (value: number) => formatDateTime(new Date(value), true)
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
  const { failures, lifetimes, tokenFailure, events, photoDownloads, latestPhotoUpload } = useSyncExternalStore(subscribeDiagnostics, getDiagnostics)
  return <section className="diagnostics"><p className="ui-fine-print">{failures.length} 筆錯誤</p>
    {photoDownloads.size > 0 && <><h2>自伺服器收到的照片文件數（本次開啟）</h2>
      <ul>{Array.from(photoDownloads, ([place, count]) => <li key={place}>{place} · {count} 張</li>)}</ul></>}
    {latestPhotoUpload && <p>最近一次上傳：{latestPhotoUpload.bytes.toLocaleString('zh-TW')} bytes · {latestPhotoUpload.width} × {latestPhotoUpload.height} px · APP1／APP13 區段：無</p>}
    <h2>App Check</h2>
    {lifetimes.length ? <ul>{lifetimes.map(item => <li key={item.expires}>收到 {time(item.seen)}，到期 {time(item.expires)}</li>)}</ul> : <p>尚未觀察到有效 token。</p>}
    {tokenFailure && <p>最近一次換發失敗：{time(tokenFailure.time)} · {tokenFailure.code}</p>}
    <h2>最近的 Firestore 錯誤</h2>
    {failures.length ? <ol>{failures.map((item, index) => <li key={index}>{time(item.time)} {item.operation} {item.path} · {item.code}</li>)}</ol> : <p>目前沒有紀錄。</p>}
    <h2>連線紀錄</h2><ol>{events.map((event, index) =>
      <li key={index}>{time(event.time)} {event.message}</li>)}</ol>
  </section>
}
