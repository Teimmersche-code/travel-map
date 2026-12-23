import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { dayLabel, type DayEntry } from '../days/schedule'
import { categoryLabels } from './PlaceForm'
import { offlineHint } from '../trips/online'
import { ServerWait, useAction } from '../trips/ui'
import { PlaceTooLargeToDelete } from '../firebase/delete-size'
import { googleLink } from './search'
import type { PlaceEntry } from './data'
import { candidate, type PlaceGroup, type PlaceRow } from './itinerary'
import { ActionButton, FormTopBar, GroupCard, Icon, MoreMenu, TopBar } from '../ui/controls'
import { formatDate } from '../ui/date-label'
import { useFormDismiss } from '../ui/form-dismiss'

export function PlaceList({ groups, editable, grouped, emptyMessage, select, reorder }: {
  groups: PlaceGroup[], editable: boolean, grouped: boolean,
  emptyMessage: string,
  select: (place: PlaceEntry) => void, reorder: (rows: PlaceRow[], from: string, to: string) => void,
}) {
  const drag = useRef<{ id: number, from: string, over: string, y: number, rows: PlaceRow[], group: HTMLElement } | null>(null)
  const [over, setOver] = useState<string>()
  const list = useRef<HTMLDivElement>(null)
  const hasPlaces = groups.some(group => group.rows.length > 0)
  useLayoutEffect(() => {
    const element = list.current
    if (!editable || !element) return
    function preventLongPress(event: TouchEvent) {
      if (event.cancelable && (event.target as Element).closest('.drag-place')) event.preventDefault()
    }
    element.addEventListener('touchstart', preventLongPress, { passive: false })
    return () => {
      element.removeEventListener('touchstart', preventLongPress)
      document.body.classList.remove('sorting-places')
      drag.current = null
    }
  }, [editable, hasPlaces])
  function start(event: PointerEvent<HTMLButtonElement>, row: PlaceRow, group: PlaceGroup) {
    if (event.button !== 0 || !event.isPrimary) return
    const element = event.currentTarget.closest<HTMLElement>('.place-group')
    if (!element) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    document.body.classList.add('sorting-places')
    drag.current = { id: event.pointerId, from: row.place.id, over: row.place.id, rows: group.rows, y: event.clientY, group: element }
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current
    if (!current || current.id !== event.pointerId || Math.abs(event.clientY - current.y) < 5) return
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-sortable-place]')
    if (target && current.group.contains(target) && target.dataset.sortablePlace) {
      current.over = target.dataset.sortablePlace
      setOver(current.over)
    }
    const panel = current.group.closest('.trip-panel-scroll')
    const bounds = panel?.getBoundingClientRect()
    if (panel && bounds) {
      if (event.clientY < bounds.top + 34) panel.scrollTop -= 14
      else if (event.clientY > bounds.bottom - 34) panel.scrollTop += 14
    }
  }
  function finish(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    document.body.classList.remove('sorting-places')
    drag.current = null
    setOver(undefined)
    if (event.type === 'pointerup' && current.from !== current.over) reorder(current.rows, current.from, current.over)
  }

  if (!hasPlaces) return <p className="trip-empty">{emptyMessage}</p>
  return <div ref={list} className="place-groups" data-editable={editable || undefined}
    onContextMenu={editable ? event => event.preventDefault() : undefined}>
    {groups.filter(group => group.rows.length).map(group => {
      const ordered = group.rows.filter(row => row.number !== undefined)
      return <section key={group.day?.id ?? group.kind} className="place-group">
        {grouped && <h2>{group.day ? dayLabel(group.day) : group.kind === 'candidates' ? '候選' : '住宿'}</h2>}
        <ul>{group.rows.map(row => {
          const { place, number, stay } = row
          const index = number === undefined ? -1 : number - 1
          return <li key={place.id} data-place-id={place.id} data-sortable-place={index >= 0 ? place.id : undefined}
            className={over === place.id ? 'place-drop' : undefined}>
            <button className="place-row" onClick={() => select(place)}>
              {number !== undefined && <span aria-hidden="true" className="place-number" style={{ background: group.day?.color }}>{number}</span>}
              {place.category === 'lodging' && <span className="place-lodging"><Icon name="house" /></span>}
              {number === undefined && place.category !== 'lodging' && <span className="place-candidate" aria-hidden="true" />}
              <span className="place-row-name">{place.name}</span>
              {(stay || place.category !== 'lodging' && place.plannedTime) && <small>{stay ?? place.plannedTime}</small>}
            </button>
            {editable && index >= 0 && ordered.length > 1 && <div className="place-reorder">
              <button className="drag-place" aria-label={`拖曳排序 ${place.name}`} onPointerDown={event => start(event, row, group)}
                onPointerMove={move} onPointerUp={finish} onPointerCancel={finish}
                onLostPointerCapture={finish}><Icon name="grip" /></button>
              <button className="keyboard-reorder" disabled={index === 0} aria-label={`上移 ${place.name}`}
                onClick={() => reorder(group.rows, place.id, ordered[index - 1].place.id)}>↑</button>
              <button className="keyboard-reorder" disabled={index === ordered.length - 1} aria-label={`下移 ${place.name}`}
                onClick={() => reorder(group.rows, place.id, ordered[index + 1].place.id)}>↓</button>
            </div>}
          </li>
        })}</ul>
      </section>
    })}
  </div>
}

function stayDuration(minutes: number) {
  const hours = Math.floor(minutes / 60)
  if (!hours) return `${minutes} 分`
  const remainder = minutes % 60
  const fraction = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 10 }).format(remainder)
  return `${hours} 小時` + (remainder ? ` ${fraction} 分` : '')
}

export function PlaceDetails({ place, days, editable, online, edit, relocate, relocateDisabled, move, remove, depart, departDisabled, close, children }: {
  place: PlaceEntry, days: DayEntry[], editable: boolean, online: boolean,
  edit: () => void, relocate: () => void, relocateDisabled: boolean, move: (id: string | null) => void, remove: () => Promise<void>,
  depart: () => void, departDisabled: boolean, close: () => void,
  children?: ReactNode,
}) {
  const [moving, setMoving] = useState(false)
  const [dayId, setDayId] = useState('')
  const dismiss = useFormDismiss(moving ? dayId : '', '')
  const deletion = useAction()
  const lodging = place.category === 'lodging'
  const alternatives = days.filter(day => day.id !== place.dayId)
  const metrics = [!lodging && place.plannedTime && '抵達 ' + place.plannedTime,
    !lodging && place.stayMinutes !== null && '停留 ' + stayDuration(place.stayMinutes), place.price && '票價 ' + place.price].filter(Boolean)
  const missing = [!lodging && !place.plannedTime && '抵達時間', !lodging && place.stayMinutes === null && '停留',
    !place.hours.trim() && '營業時間', !place.price.trim() && '票價', !place.note.trim() && '備註'].filter(Boolean)

  function removePlace() {
    if (!navigator.onLine) { deletion.setError(offlineHint); return }
    if (deletion.busy) return
    if (!window.confirm(`確定刪除「${place.name}」及其照片、連線與方案？`)) return
    void deletion.run(remove, error => error instanceof PlaceTooLargeToDelete
        ? `「${place.name}」的照片與路線資料太多，無法一次刪除。請先逐張刪除照片或刪除部分連線，再刪除地點。`
        : `無法刪除「${place.name}」，請確認網路後再試一次。`, 'submit')
  }
  return <section className="place-detail" aria-label="地點詳情">
    <TopBar leading={<ActionButton variant="icon" onClick={() => dismiss.request(close)} aria-label="返回地點清單"><Icon name="back" /></ActionButton>}
      title={<h2>{place.name}</h2>} subtitle={categoryLabels[place.category]} actions={editable && <MoreMenu label="地點選單">
        <button className={!online ? 'needs-network' : ''} aria-disabled={!online} disabled={relocateDisabled}
          onClick={relocate}>重新定位{!online && <small>需要網路</small>}</button>
        {!lodging && alternatives.length > 0 && <button onClick={() => { setDayId(''); setMoving(true) }}>移到其他天</button>}
        {!candidate(place, days) && <button onClick={() => move(null)}>移到候選</button>}
        <a href={googleLink(place)} target="_blank" rel="noreferrer">在 Google Maps 開啟</a>
        <button className={'danger' + (!online ? ' needs-network' : '')} disabled={deletion.busy} aria-disabled={!online}
          onClick={removePlace}>刪除地點{!online && <small>需要網路</small>}</button>
      </MoreMenu>} />
    <ServerWait action={deletion} />
    {metrics.length > 0 && <p className="place-metrics">{metrics.join(' · ')}</p>}
    {(place.hours || place.note || place.links.length > 0 || lodging && place.checkInDate) && <dl>
      {lodging && place.checkInDate && <><dt>入住</dt><dd>{formatDate(place.checkInDate)}</dd></>}
      {lodging && place.checkOutDate && <><dt>退房</dt><dd>{formatDate(place.checkOutDate, !!place.checkInDate && place.checkInDate.slice(0, 4) !== place.checkOutDate.slice(0, 4))}</dd></>}
      {place.hours && <><dt>營業時間</dt><dd>{place.hours}</dd></>}
      {place.note && <><dt>備註</dt><dd className="place-note">{place.note}</dd></>}
      {place.links.length > 0 && <><dt>連結</dt><dd><ul>{place.links.map((link, index) => <li key={index}>
        <a href={/^https?:\/\//.test(link.url) ? link.url : undefined} target="_blank" rel="noreferrer">{link.label || link.url}</a>
      </li>)}</ul></dd></>}
    </dl>}
    {editable && moving && !lodging && <form onSubmit={event => {
      event.preventDefault()
      if (dayId && alternatives.some(day => day.id === dayId)) { move(dayId); setMoving(false) }
    }}>
      <FormTopBar title="移到其他天" cancel={() => dismiss.request(() => setMoving(false))} submit="移動" disabled={!dayId} />
      <GroupCard rows><label className="ui-field-row"><select aria-label="選擇日期" required value={dayId} onChange={event => setDayId(event.target.value)}>
        <option value="">選擇日期</option>{alternatives.map(day => <option key={day.id} value={day.id}>{dayLabel(day)}</option>)}
      </select></label></GroupCard>
    </form>}
    {dismiss.confirmation}
    {deletion.error && <p role="status">{deletion.error}</p>}
    {children}
    <div className="place-detail-actions">{editable ? <>
      <ActionButton className="text-action" onClick={edit}>編輯資訊{missing.length > 0 && `（${missing.length} 項未填）`}</ActionButton>
      <ActionButton variant="primary" disabled={departDisabled} onClick={depart}>從這裡出發 →</ActionButton>
    </> : <a className="ui-button ui-primary" href={googleLink(place)} target="_blank" rel="noreferrer">在 Google Maps 開啟</a>}</div>
  </section>
}
