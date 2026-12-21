import { useId, useState, type CSSProperties } from 'react'
import { offlineHint } from '../trips/online'
import { ServerWait, useAction } from '../trips/ui'
import { dayLabel, type DayEntry } from '../days/schedule'
import type { Place } from '../model'
import type { PlaceFields } from './data'
import { ActionButton, BottomSheet, CardAction, DateFields, DateTimeField, FormTopBar, GroupCard, MoreMenu, WarningLine } from '../ui/controls'
import { useFormDismiss } from '../ui/form-dismiss'
import type { TripDates } from '../ui/DateCalendar'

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

export function PlaceForm({ initial, days, trip, save, cancel, editing = false, machineTranslated }: {
  initial: PlaceFields, days: DayEntry[], trip: TripDates, save: (fields: PlaceFields, original: PlaceFields) => Promise<void>, cancel: () => void, editing?: boolean,
  machineTranslated?: boolean,
}) {
  const [original] = useState<PlaceFields>(() => ({
    name: initial.name, lat: initial.lat, lng: initial.lng, category: initial.category, dayId: initial.dayId, order: initial.order,
    plannedTime: initial.plannedTime, stayMinutes: initial.stayMinutes, note: initial.note, hours: initial.hours, price: initial.price,
    links: initial.links, checkInDate: initial.checkInDate, checkOutDate: initial.checkOutDate,
  }))
  const [fields, setFields] = useState(original)
  const dismiss = useFormDismiss(fields)
  const action = useAction()
  const [linkEditor, setLinkEditor] = useState<{ index: number; link: PlaceFields['links'][number] }>()
  const lodging = fields.category === 'lodging'
  const currentDay = days.find(day => day.id === fields.dayId)
  const [hoursExample, priceExample, noteExample] = examples[fields.category]
  const nights = fields.checkInDate && fields.checkOutDate ?
    (Date.parse(fields.checkOutDate) - Date.parse(fields.checkInDate)) / 86400000 : null
  function change<K extends keyof PlaceFields>(key: K, value: PlaceFields[K]) {
    setFields(current => ({ ...current, [key]: value }))
  }
  return <><form className="place-form" onSubmit={event => {
    event.preventDefault()
    if (action.busy || !fields.name.trim()) return
    if (fields.links.some(link => !/^https?:\/\/[^\s]+$/.test(link.url))) {
      action.setError('連結須以 http:// 或 https:// 開頭。'); return
    }
    if (lodging && fields.checkOutDate && (!fields.checkInDate || fields.checkInDate > fields.checkOutDate)) {
      action.setError(fields.checkInDate ? '退房日期不可早於入住日期。' : '請先填入住日期。'); return
    }
    void action.run(() => save({ ...fields, name: fields.name.trim(), dayId: lodging ? null : fields.dayId,
      checkInDate: lodging ? fields.checkInDate : null, checkOutDate: lodging ? fields.checkOutDate : null }, original),
    error => error instanceof Error && error.message === offlineHint ? offlineHint : '無法儲存地點，請確認行程權限後重試。',
    editing ? undefined : 'submit')
  }}>
    <FormTopBar title={editing ? '編輯地點' : '新增地點'} cancel={() => { if (!action.busy) dismiss.request(cancel) }}
      submit={editing ? '儲存' : '新增'} disabled={action.busy || !fields.name.trim()} />
    <ServerWait action={action} />
    <GroupCard rows><label className="ui-field-row"><input aria-label="名稱" placeholder="名稱" required maxLength={200}
      value={fields.name} onChange={event => change('name', event.target.value)} /></label>
      {machineTranslated && fields.name === original.name && <small className="ui-field-note ui-fine-print">中文為機器翻譯</small>}
    </GroupCard>
    <div className="choice-tags" role="group" aria-label="分類">{(Object.keys(categoryLabels) as Place['category'][]).map(value =>
      <ActionButton key={value} aria-pressed={fields.category === value} onClick={() => change('category', value)}>{categoryLabels[value]}</ActionButton>)}</div>
    <GroupCard rows>
      {!lodging && <label className="ui-field-row"><span>天</span><span className="place-day-select">
        <span aria-hidden="true" className={currentDay ? 'day-dot' : 'candidate-dot'}
          style={currentDay && { '--day-color': currentDay.color } as CSSProperties} />
        <select value={currentDay?.id ?? ''} onChange={event => change('dayId', event.target.value || null)}>
          <option value="">候選</option>{days.map(day => <option value={day.id} key={day.id}>{dayLabel(day)}</option>)}
        </select>
      </span></label>}
      {lodging ? <DateFields trip={trip} paired fields={[
        { label: '入住日期', value: fields.checkInDate ?? '', max: fields.checkOutDate ?? undefined,
          onChange: value => change('checkInDate', value || null) },
        { label: '退房日期', value: fields.checkOutDate ?? '', min: fields.checkInDate ?? undefined,
          onChange: value => change('checkOutDate', value || null) },
      ]} /> : <div className="place-field-grid place-timing">
        <DateTimeField label="抵達時間" type="time" value={fields.plannedTime ?? ''} onChange={value => change('plannedTime', value || null)} />
        <label className="ui-field-row"><span>停留</span><span className="stay-value">
          <input aria-label="停留" type="number" min="0" step="any" inputMode="numeric"
          placeholder="例：90" value={fields.stayMinutes ?? ''}
          onChange={event => change('stayMinutes', event.target.value === '' ? null : event.target.valueAsNumber)} /><small>分鐘</small>
        </span></label>
      </div>}
      {lodging ? nights !== null && nights >= 0 && <small className="ui-field-note ui-fine-print">共 {nights} 晚 · 起訖日每天顯示</small>
        : <small className="ui-field-note ui-fine-print">僅供參考</small>}
    </GroupCard>
    <GroupCard rows title="資訊">
      <label className="ui-field-row"><span>營業時間</span><input maxLength={1000} placeholder={hoursExample} value={fields.hours} onChange={event => change('hours', event.target.value)} /></label>
      <label className="ui-field-row"><span>票價</span><input maxLength={500} placeholder={priceExample} value={fields.price} onChange={event => change('price', event.target.value)} /></label>
      <label className="ui-field-row"><span>備註</span><textarea rows={3} maxLength={5000} placeholder={noteExample} value={fields.note} onChange={event => change('note', event.target.value)} /></label>
    </GroupCard>
    <GroupCard rows title="連結">
      {fields.links.map((link, index) => <div className="inline-item" key={index}>
        <div>{link.label || '連結'}<div className="ui-fine-print link-summary">{link.url}</div></div>
        <MoreMenu label={`連結 ${index + 1} 操作`} inline>
          <button type="button" onClick={() => setLinkEditor({ index, link })}>修改</button>
          <button type="button" className="danger" onClick={() => change('links', fields.links.filter((_, i) => i !== index))}>移除連結</button>
        </MoreMenu>
      </div>)}
      {fields.links.length < 20 && <CardAction add onClick={() => setLinkEditor({ index: fields.links.length, link: { label: '', url: '' } })}>＋ 新增連結</CardAction>}
    </GroupCard>
    {action.error && <WarningLine>{action.error}</WarningLine>}
  </form>
    {linkEditor && <LinkForm title={linkEditor.index === fields.links.length ? '新增連結' : '修改連結'} link={linkEditor.link}
      close={() => setLinkEditor(undefined)} save={link => {
        const links = fields.links.slice()
        links[linkEditor.index] = link
        change('links', links)
        setLinkEditor(undefined)
      }} />}
    {dismiss.confirmation}
  </>
}

function LinkForm({ title, link, close, save }: {
  title: string; link: PlaceFields['links'][number]; close: () => void; save: (link: PlaceFields['links'][number]) => void
}) {
  const [label, setLabel] = useState(link.label)
  const [url, setUrl] = useState(link.url)
  const formId = useId()
  const dismiss = useFormDismiss({ label, url })
  return <><BottomSheet title={title} close={() => dismiss.request(close)}
    formAction={{ formId, label: '儲存', disabled: !url.trim() }}>
    <form id={formId} className="place-form" onSubmit={event => {
      event.preventDefault()
      if (!/^https?:\/\/[^\s]+$/.test(url.trim())) {
        const input = event.currentTarget.elements.namedItem('url') as HTMLInputElement
        input.setCustomValidity('請輸入 http:// 或 https:// 網址。'); input.reportValidity(); return
      }
      save({ label: label.trim(), url: url.trim() })
    }}>
      <GroupCard rows>
        <label className="ui-field-row"><span>連結名稱</span><input maxLength={100} value={label} onChange={event => setLabel(event.target.value)} /></label>
        <label className="ui-field-row"><span>網址</span><input name="url" type="url" maxLength={2048} required value={url}
          onChange={event => { setUrl(event.target.value); event.currentTarget.setCustomValidity('') }} /></label>
      </GroupCard>
    </form>
  </BottomSheet>{dismiss.confirmation}</>
}
