import { useState } from 'react'
import type { OptionDetails, OptionEntry } from './data'
import { FormTopBar, GroupCard, WarningLine } from '../ui/controls'
import { useFormDismiss } from '../ui/form-dismiss'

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
  const [fareText, setFare] = useState(editor.fare)
  const [urlText, setUrl] = useState(editor.googleMapsUrl ?? '')
  const [durationText, setDuration] = useState(String(editor.durationMin ?? ''))
  const [distanceText, setDistance] = useState(String(editor.distanceM ?? ''))
  const dismiss = useFormDismiss({ fareText, urlText, durationText, distanceText })
  const cancel = () => dismiss.request(close)
  function finish(fields: OptionDetails) {
    save(fields)
    close()
  }
  if (kind === 'details') return <><form onSubmit={event => {
    event.preventDefault()
    const fare = fareText.trim()
    const url = urlText.trim()
    const fields: OptionDetails = {}
    if (fare !== editor.fare) fields.fare = fare
    if (url !== (editor.googleMapsUrl ?? '')) {
      if (url && !routeUrl(url)) { setError('請輸入有效的路線網址。'); return }
      fields.googleMapsUrl = url || null
    }
    finish(fields)
  }}>
    <FormTopBar title="票價與連結" cancel={cancel} submit="儲存" />
    <GroupCard rows>
      <label className="ui-field-row"><span>票價</span><input maxLength={200} value={fareText} onChange={event => setFare(event.target.value)} /></label>
      <label className="ui-field-row"><input aria-label="Google Maps 路線連結" placeholder="Google Maps 路線連結" type="url"
        maxLength={2048} value={urlText} onChange={event => setUrl(event.target.value)} /></label>
    </GroupCard>
    {error && <WarningLine>{error}</WarningLine>}
  </form>{dismiss.confirmation}</>
  return <><form onSubmit={event => {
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
    <FormTopBar title={kind === 'google' ? 'Google Maps 數值' : '手動修正時間與距離'}
      cancel={cancel} submit="儲存" disabled={!durationText && !distanceText} />
    <GroupCard rows>
      <label className="ui-field-row"><span>時間（分鐘）</span><input name="durationMin" type="number" step="any" min="0" inputMode="decimal"
        value={durationText} onChange={event => setDuration(event.target.value)} /></label>
      <label className="ui-field-row"><span>距離（公尺）</span><input name="distanceM" type="number" step="any" min="0" inputMode="decimal"
        value={distanceText} onChange={event => setDistance(event.target.value)} /></label>
    </GroupCard>
    {error && <WarningLine>{error}</WarningLine>}
  </form>{dismiss.confirmation}</>
}

export function OptionDetails({ option }: { option: OptionEntry }) {
  const link = option.googleMapsUrl && routeUrl(option.googleMapsUrl)
  return <>
    {option.fare && <p>票價 {option.fare}</p>}
    {link && <a className="map-link" href={link} target="_blank" rel="noreferrer">在 Google Maps 開啟此路線</a>}
  </>
}
