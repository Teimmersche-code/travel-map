import { useSyncExternalStore } from 'react'
import { getDiagnostics, subscribeDiagnostics } from './diagnostics'

const time = (value: number) => new Date(value).toLocaleString('zh-TW', { hour12: false })
export function DiagnosticsPanel() {
  const { failures, lifetimes, tokenFailure, events, photoDownloads, latestPhotoUpload } = useSyncExternalStore(subscribeDiagnostics, getDiagnostics)
  return <details className="diagnostics"><summary>同步診斷（{failures.length} 筆錯誤）</summary>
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
  </details>
}
