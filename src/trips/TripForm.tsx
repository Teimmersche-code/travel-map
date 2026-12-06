import { offlineHint, useOnline } from './online'
import { useState } from 'react'
import type { Details } from './data'
import { useAction } from './ui'

export function TripForm({ initial, save, cancel }: {
  initial?: Details, save: (details: Details) => Promise<void>, cancel: () => void,
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [start, setStart] = useState(initial?.startDate ?? '')
  const [end, setEnd] = useState(initial?.endDate ?? '')
  const [timezone, setTimezone] = useState(initial?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone)
  const online = useOnline()
  const action = useAction()
  return <form onSubmit={event => {
    event.preventDefault()
    if (!navigator.onLine) { action.setError(offlineHint); return }
    const zone = timezone.trim()
    try { new Intl.DateTimeFormat('zh-TW', { timeZone: zone }) }
    catch { action.setError('請輸入有效的時區，例如 Asia/Taipei。'); return }
    void action.run(() => save({ name: name.trim(), startDate: start || null, endDate: end || null, timezone: zone, countries: initial?.countries ?? [] }),
      '儲存失敗，請確認網路與行程權限後重試。')
  }}>
    <label>行程名稱<input required maxLength={100} value={name} onChange={e => setName(e.target.value)} /></label>
    <div className="dates">
      <label>出發日期（選填）<input type="date" value={start} max={end || undefined} onChange={e => setStart(e.target.value)} /></label>
      <label>結束日期（選填）<input type="date" value={end} min={start || undefined} onChange={e => setEnd(e.target.value)} /></label>
    </div>
    {initial && <label>備用時區
      <input required maxLength={100} autoCapitalize="none" spellCheck={false} value={timezone} onChange={e => setTimezone(e.target.value)} />
      <small>連線查詢依出發地點自動判斷時區，判斷不出時才使用</small>
    </label>}
    {action.error && <p role="alert">{action.error}</p>}
    <div className="buttons"><button type="button" disabled={action.busy} onClick={cancel}>取消</button>
      <button className={online ? "primary" : "needs-network"} disabled={action.busy || !name.trim()}>{initial ? '儲存變更' : '建立行程'}</button></div>
  </form>
}
