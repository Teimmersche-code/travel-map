import { useState } from 'react'
import type { OptionDetails, OptionEntry } from './data'

function routeUrl(text: string) {
  if (text.length > 2048 || !/^https?:\/\/[^\s/?#]+[^\s]*$/.test(text)) return
  try { return new URL(text).hostname ? text : undefined } catch { return undefined }
}

export type OptionEditorKind = 'details' | 'manual' | 'google'

export function OptionDetailsEditor({ option, kind, close, save }: {
  option: OptionEntry; kind: OptionEditorKind; close: () => void; save: (fields: OptionDetails) => void;
}) {
  const [editor] = useState(option)
  const [error, setError] = useState('')
  function finish(fields: OptionDetails) {
    save(fields)
    close()
  }
  if (kind === 'details') return <form onSubmit={event => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const fare = String(data.get('fare')).trim()
    const url = String(data.get('routeUrl')).trim()
    const fields: OptionDetails = {}
    if (fare !== editor.fare) fields.fare = fare
    if (url !== (editor.googleMapsUrl ?? '')) {
      if (url && !routeUrl(url)) { setError('請輸入有效的 http 或 https 網址。'); return }
      fields.googleMapsUrl = url || null
    }
    finish(fields)
  }}>
    <label>票價<input name="fare" maxLength={200} defaultValue={editor.fare} /></label>
    <label>Google Maps 路線連結<input name="routeUrl" type="url" maxLength={2048} defaultValue={editor.googleMapsUrl ?? ''} /></label>
    {error && <p role="alert">{error}</p>}
    <div className="buttons"><button type="button" onClick={close}>取消</button><button>儲存</button></div>
  </form>
  return <form onSubmit={event => {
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
    if (Object.keys(fields).length || option.timeSource !== kind) fields.timeSource = kind
    finish(fields)
  }}>
    <h4>{kind === 'google' ? 'Google Maps 數值' : '手動修正時間與距離'}</h4>
    <label>時間（分鐘）<input name="durationMin" type="number" step="any" min="0" inputMode="decimal" defaultValue={editor.durationMin ?? ''} /></label>
    <label>距離（公尺）<input name="distanceM" type="number" step="any" min="0" inputMode="decimal" defaultValue={editor.distanceM ?? ''} /></label>
    {error && <p role="alert">{error}</p>}
    <div className="buttons"><button type="button" onClick={close}>取消</button><button>儲存</button></div>
  </form>
}

export function OptionDetails({ option }: { option: OptionEntry }) {
  const link = option.googleMapsUrl && routeUrl(option.googleMapsUrl)
  return <>
    {option.fare && <p>票價 {option.fare}</p>}
    {link && <a className="map-link" href={link} target="_blank" rel="noreferrer">在 Google Maps 開啟此路線</a>}
  </>
}
