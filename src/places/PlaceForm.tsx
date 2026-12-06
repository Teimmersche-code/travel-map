import { useState, type CSSProperties } from 'react'
import { offlineHint, useNetworkMessage } from '../trips/online'
import { dayLabel, type DayEntry } from '../days/schedule'
import type { Place } from '../model'
import type { PlaceFields } from './data'
import { ActionButton, BottomSheet, FormTopBar, GroupCard, MoreMenu, WarningLine } from '../ui/controls'

export const categoryLabels: Record<Place['category'], string> = {
  sight: '景點', food: '餐廳', cafe: '咖啡廳', shop: '購物', lodging: '住宿', station: '車站', other: '其他',
}
const examples: Record<Place['category'], [string, string, string]> = {
  sight: ['10:00–17:00，週一休館', '成人 €12', '預約導覽'],
  food: ['午餐 11:30–14:00', '套餐約 €20', '預約及過敏資訊'],
  cafe: ['08:00–16:00', '咖啡約 €4', '戶外座位'],
  shop: ['週六 09:00–13:00', '紀念品約 €10', '購物清單'],
  lodging: ['櫃台 07:00–22:00', '每晚約 €90', '入住方式或行李寄放'],
  station: ['售票處 06:00–20:00', '單程約 €3', '入口或月台'],
  other: ['開放時段', '費用或免費入場', '要記得的事'],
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
  const [linkEditor, setLinkEditor] = useState<{ index: number; link: PlaceFields['links'][number] }>()
  const lodging = fields.category === 'lodging'
  const currentDay = days.find(day => day.id === fields.dayId)
  const [hoursExample, priceExample, noteExample] = examples[fields.category]
  const nights = fields.checkInDate && fields.checkOutDate ?
    (Date.parse(fields.checkOutDate) - Date.parse(fields.checkInDate)) / 86400000 : null
  function change<K extends keyof PlaceFields>(key: K, value: PlaceFields[K]) {
    setFields(current => ({ ...current, [key]: value }))
  }
  return <><form className="place-form" onSubmit={async event => {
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
    <FormTopBar title={editing ? '編輯地點' : '新增地點'} cancel={() => { if (!saving) cancel() }}
      submit={editing ? '儲存' : '新增'} disabled={saving || !fields.name.trim()} />
    <label>名稱<input required maxLength={200} value={fields.name} onChange={event => change('name', event.target.value)} /></label>
    <div className="choice-tags" role="group" aria-label="分類">{(Object.keys(categoryLabels) as Place['category'][]).map(value =>
      <ActionButton key={value} aria-pressed={fields.category === value} onClick={() => change('category', value)}>{categoryLabels[value]}</ActionButton>)}</div>
    <GroupCard>
      {!lodging && <label>天數<span className="place-day-select">
        <span aria-hidden="true" className={currentDay ? 'day-dot' : 'candidate-dot'}
          style={currentDay && { '--day-color': currentDay.color } as CSSProperties} />
        <select value={currentDay?.id ?? ''} onChange={event => change('dayId', event.target.value || null)}>
          <option value="">候選清單</option>{days.map(day => <option value={day.id} key={day.id}>{dayLabel(day)}</option>)}
        </select>
      </span></label>}
      <div className="place-field-grid">{lodging ? <>
        <label>入住日期<input type="date" value={fields.checkInDate ?? ''} max={fields.checkOutDate ?? undefined}
          onChange={event => change('checkInDate', event.target.value || null)} /></label>
        <label>退房日期<input type="date" value={fields.checkOutDate ?? ''} min={fields.checkInDate ?? undefined}
          onChange={event => change('checkOutDate', event.target.value || null)} /></label>
      </> : <>
        <label>預計時間<input type="time" value={fields.plannedTime ?? ''} onChange={event => change('plannedTime', event.target.value || null)} /></label>
        <label>停留（分鐘）<input type="number" min="0" step="any" inputMode="numeric" value={fields.stayMinutes ?? ''}
          onChange={event => change('stayMinutes', event.target.value === '' ? null : event.target.valueAsNumber)} /></label>
      </>}</div>
      {lodging && nights !== null && nights >= 0 && <small className="ui-fine-print">共 {nights} 晚 · 起訖日每天顯示</small>}
    </GroupCard>
    <GroupCard title="資訊">
      <label>營業時間<input maxLength={1000} placeholder={hoursExample} value={fields.hours} onChange={event => change('hours', event.target.value)} /></label>
      <label>票價<input maxLength={500} placeholder={priceExample} value={fields.price} onChange={event => change('price', event.target.value)} /></label>
      <label>備註<textarea rows={3} maxLength={5000} placeholder={noteExample} value={fields.note} onChange={event => change('note', event.target.value)} /></label>
    </GroupCard>
    <GroupCard title="連結">
      {fields.links.map((link, index) => <div className="inline-item" key={index}>
        <div>{link.label || '連結'}<div className="ui-fine-print link-summary">{link.url}</div></div>
        <MoreMenu label={`連結 ${index + 1} 操作`} inline>
          <button type="button" onClick={() => setLinkEditor({ index, link })}>修改</button>
          <button type="button" className="danger" onClick={() => change('links', fields.links.filter((_, i) => i !== index))}>移除連結</button>
        </MoreMenu>
      </div>)}
      {fields.links.length < 20 && <ActionButton onClick={() => setLinkEditor({ index: fields.links.length, link: { label: '', url: '' } })}>＋ 新增連結</ActionButton>}
    </GroupCard>
    {error && <WarningLine>{error}</WarningLine>}
  </form>
    {linkEditor && <BottomSheet title={linkEditor.index === fields.links.length ? '新增連結' : '修改連結'} close={() => setLinkEditor(undefined)}>
      <form className="place-form" onSubmit={event => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const url = String(form.get('url')).trim()
        if (!/^https?:\/\/[^\s]+$/.test(url)) {
          const input = event.currentTarget.elements.namedItem('url') as HTMLInputElement
          input.setCustomValidity('請輸入 http:// 或 https:// 網址。'); input.reportValidity(); return
        }
        const links = fields.links.slice()
        links[linkEditor.index] = { label: String(form.get('label')).trim(), url }
        change('links', links)
        setLinkEditor(undefined)
      }}>
        <label>連結名稱<input name="label" maxLength={100} defaultValue={linkEditor.link.label} /></label>
        <label>網址<input name="url" type="url" maxLength={2048} required defaultValue={linkEditor.link.url}
          onInput={event => event.currentTarget.setCustomValidity('')} /></label>
        <ActionButton variant="primary" type="submit">儲存連結</ActionButton>
      </form>
    </BottomSheet>}
  </>
}
