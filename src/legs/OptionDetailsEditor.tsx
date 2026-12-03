import { useState } from 'react'
import type { OptionDetails, OptionEntry } from './data'

function routeUrl(text: string) {
  if (text.length > 2048 || !/^https?:\/\/[^\s/?#]+[^\s]*$/.test(text)) return
  try { return new URL(text).hostname ? text : undefined } catch { return undefined }
}

type Editor = { kind: 'details'; fare: string; routeUrl: string } |
  { kind: 'manual' | 'google'; durationMin: number | null; distanceM: number | null }

export function OptionDetailsEditor({ option, editable, save }: {
  option: OptionEntry; editable: boolean; save: (fields: OptionDetails) => void;
}) {
  const [editor, setEditor] = useState<Editor>()
  const [error, setError] = useState('')
  function open(next?: Editor) {
    setError('')
    setEditor(next)
  }
  function finish(fields: OptionDetails) {
    save(fields)
    open()
  }
  if (editor?.kind === 'details') return <form onSubmit={event => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const fare = String(data.get('fare')).trim()
    const url = String(data.get('routeUrl')).trim()
    const fields: OptionDetails = {}
    if (fare !== editor.fare) fields.fare = fare
    if (url !== editor.routeUrl) {
      if (url && !routeUrl(url)) { setError('請輸入有效的 http 或 https 網址。'); return }
      fields.googleMapsUrl = url || null
    }
    finish(fields)
  }}>
    <label>票價<input name="fare" maxLength={200} defaultValue={editor.fare} /></label>
    <label>Google Maps 路線連結<input name="routeUrl" type="url" maxLength={2048} defaultValue={editor.routeUrl} /></label>
    {error && <p role="alert">{error}</p>}
    <div className="buttons"><button type="button" onClick={() => open()}>取消</button><button>儲存</button></div>
  </form>
  if (editor) return <form onSubmit={event => {
    event.preventDefault()
    const form = event.currentTarget
    const duration = (form.elements.namedItem('durationMin') as HTMLInputElement).valueAsNumber
    const distance = (form.elements.namedItem('distanceM') as HTMLInputElement).valueAsNumber
    const durationMin = Number.isFinite(duration) ? duration : null
    const distanceM = Number.isFinite(distance) ? distance : null
    if (durationMin === null && distanceM === null) { setError('請至少填寫時間或距離。'); return }
    const fields: OptionDetails = {}
    if (durationMin !== editor.durationMin) fields.durationMin = durationMin
    if (distanceM !== editor.distanceM) fields.distanceM = distanceM
    if (Object.keys(fields).length || option.timeSource !== editor.kind) fields.timeSource = editor.kind
    finish(fields)
  }}>
    <h4>{editor.kind === 'google' ? 'Google Maps 數值' : '手動修正時間與距離'}</h4>
    <label>時間（分鐘）<input name="durationMin" type="number" step="any" min="0" inputMode="decimal" defaultValue={editor.durationMin ?? ''} /></label>
    <label>距離（公尺）<input name="distanceM" type="number" step="any" min="0" inputMode="decimal" defaultValue={editor.distanceM ?? ''} /></label>
    {error && <p role="alert">{error}</p>}
    <div className="buttons"><button type="button" onClick={() => open()}>取消</button><button>儲存</button></div>
  </form>

  const link = option.googleMapsUrl && routeUrl(option.googleMapsUrl)
  const { durationMin, distanceM } = option
  return <>
    {option.fare && <p>票價 {option.fare}</p>}
    {link && <a className="map-link" href={link} target="_blank" rel="noreferrer">在 Google Maps 開啟此路線</a>}
    {editable && <div className="buttons">
      <button onClick={() => open({ kind: 'details', fare: option.fare, routeUrl: option.googleMapsUrl ?? '' })}>編輯票價與連結</button>
      <button onClick={() => open({ kind: 'manual', durationMin, distanceM })}>手動修正時間與距離</button>
      <button onClick={() => open({ kind: 'google', durationMin, distanceM })}>改用 Google Maps 數值</button>
    </div>}
  </>
}
