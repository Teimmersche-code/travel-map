import { useState } from 'react'
import { offlineHint, useNetworkMessage } from '../trips/online'
import { dayLabel, type DayEntry } from '../days/schedule'
import type { Place } from '../model'
import type { PlaceFields } from './data'

export const categoryLabels: Record<Place['category'], string> = {
  sight: '景點', food: '餐廳', cafe: '咖啡廳', shop: '購物', lodging: '住宿', station: '車站', other: '其他',
}

export function PlaceForm({ initial, days, save, cancel, editing = false }: {
  initial: PlaceFields, days: DayEntry[], save: (fields: PlaceFields, original: PlaceFields) => Promise<void>, cancel: () => void, editing?: boolean,
}) {
  const [original] = useState<PlaceFields>(() => ({
    name: initial.name, lat: initial.lat, lng: initial.lng, category: initial.category, dayId: initial.dayId, order: initial.order,
    plannedTime: initial.plannedTime, stayMinutes: initial.stayMinutes, note: initial.note, hours: initial.hours, price: initial.price,
    links: initial.links, checkInDate: initial.checkInDate, checkOutDate: initial.checkOutDate,
  }))
  const [fields, setFields] = useState(original)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useNetworkMessage()
  const lodging = fields.category === 'lodging'
  function change<K extends keyof PlaceFields>(key: K, value: PlaceFields[K]) {
    setFields(current => ({ ...current, [key]: value }))
  }
  return <form className="place-form" onSubmit={async event => {
    event.preventDefault()
    if (saving || !fields.name.trim()) return
    if (fields.links.some(link => !/^https?:\/\/[^\s]+$/.test(link.url))) {
      setError('請為每筆連結填入 http:// 或 https:// 網址。'); return
    }
    if (lodging && fields.checkOutDate && (!fields.checkInDate || fields.checkInDate > fields.checkOutDate)) {
      setError('請先填入住日期，退房日期須在入住日期當天或之後。'); return
    }
    setError('')
    setSaving(true)
    try {
      await save({ ...fields, name: fields.name.trim(), dayId: lodging ? null : fields.dayId,
        checkInDate: lodging ? fields.checkInDate : null, checkOutDate: lodging ? fields.checkOutDate : null }, original)
    } catch (error) {
      setError(error instanceof Error && error.message === offlineHint ? offlineHint : '無法儲存地點，請確認行程權限後重試。')
      setSaving(false)
    }
  }}>
    <label>名稱<input required maxLength={200} value={fields.name} onChange={event => change('name', event.target.value)} /></label>
    <div className="place-field-grid">
      <label>分類<select value={fields.category} onChange={event => change('category', event.target.value as Place['category'])}>
        {Object.entries(categoryLabels).map(([value, text]) => <option value={value} key={value}>{text}</option>)}
      </select></label>
      {!lodging && <label>天數<select value={fields.dayId ?? ''} onChange={event => change('dayId', event.target.value || null)}>
        <option value="">候選清單</option>{days.map(day => <option value={day.id} key={day.id}>{dayLabel(day)}</option>)}
      </select></label>}
      {lodging && <>
        <label>入住日期<input type="date" value={fields.checkInDate ?? ''} max={fields.checkOutDate ?? undefined}
          onChange={event => change('checkInDate', event.target.value || null)} /></label>
        <label>退房日期<input type="date" value={fields.checkOutDate ?? ''} min={fields.checkInDate ?? undefined}
          onChange={event => change('checkOutDate', event.target.value || null)} /></label>
      </>}
      <label>預計時間<input type="time" value={fields.plannedTime ?? ''} onChange={event => change('plannedTime', event.target.value || null)} /></label>
      <label>停留時間（分鐘）<input type="number" min="0" step="any" inputMode="numeric" value={fields.stayMinutes ?? ''}
        onChange={event => change('stayMinutes', event.target.value === '' ? null : event.target.valueAsNumber)} /></label>
    </div>
    <label>營業時間<input maxLength={1000} value={fields.hours} onChange={event => change('hours', event.target.value)} /></label>
    <label>票價<input maxLength={500} value={fields.price} onChange={event => change('price', event.target.value)} /></label>
    <label>備註<textarea rows={3} maxLength={5000} value={fields.note} onChange={event => change('note', event.target.value)} /></label>
    <fieldset><legend>連結</legend>
      {fields.links.map((link, index) => <div className="place-link" key={index}>
        <label>連結名稱<input maxLength={100} value={link.label}
          onChange={event => change('links', fields.links.map((item, i) => i === index ? { ...link, label: event.target.value } : item))} /></label>
        <label>網址<input type="url" required maxLength={2048} value={link.url}
          onChange={event => change('links', fields.links.map((item, i) => i === index ? { ...link, url: event.target.value } : item))} /></label>
        <button type="button" onClick={() => change('links', fields.links.filter((_, i) => i !== index))}>移除連結</button>
      </div>)}
      <button type="button" disabled={fields.links.length === 20}
        onClick={() => change('links', [...fields.links, { label: '', url: '' }])}>新增連結</button>
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <div className="buttons"><button type="button" disabled={saving} onClick={cancel}>取消</button>
      <button className="primary" disabled={saving || !fields.name.trim()}>{editing ? '儲存變更' : '新增地點'}</button></div>
  </form>
}
