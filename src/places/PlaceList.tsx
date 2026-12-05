import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { dayLabel, type DayEntry } from '../days/schedule'
import { categoryLabels } from './PlaceForm'
import { offlineHint, useNetworkMessage } from '../trips/online'
import { PlaceTooLargeToDelete } from '../firebase/delete-size'
import { googleLink, type LocationResult } from './search'
import type { PlaceEntry } from './data'
import { candidate, type PlaceGroup, type PlaceRow } from './itinerary'
import { Icon } from '../ui/controls'

export function PlaceList({ groups, editable, grouped, select, reorder }: {
  groups: PlaceGroup[], editable: boolean, grouped: boolean,
  select: (place: PlaceEntry) => void, reorder: (rows: PlaceRow[], from: string, to: string) => void,
}) {
  const drag = useRef<{ from: string, over: string, y: number, rows: PlaceRow[], group: HTMLElement } | null>(null)
  const [over, setOver] = useState<string>()
  function start(event: PointerEvent<HTMLButtonElement>, row: PlaceRow, group: PlaceGroup) {
    if (event.button !== 0 || !event.isPrimary) return
    const element = event.currentTarget.closest<HTMLElement>('.place-group')
    if (!element) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { from: row.place.id, over: row.place.id, rows: group.rows, y: event.clientY, group: element }
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current
    if (!current || Math.abs(event.clientY - current.y) < 5) return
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
  function finish(commit: boolean) {
    const current = drag.current
    drag.current = null
    setOver(undefined)
    if (commit && current && current.from !== current.over) reorder(current.rows, current.from, current.over)
  }

  const hasPlaces = groups.some(group => group.rows.length > 0)
  if (!hasPlaces) return <p className="trip-empty">這裡還沒有地點。</p>
  return <div className="place-groups">
    {groups.filter(group => group.rows.length).map(group => {
      const ordered = group.rows.filter(row => row.number !== undefined)
      return <section key={group.day?.id ?? group.kind} className="place-group">
        {grouped && <h2>{group.day ? dayLabel(group.day) : group.kind === 'candidates' ? '候選清單' : '住宿'}</h2>}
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
                onPointerMove={move} onPointerUp={() => finish(true)} onPointerCancel={() => finish(false)}
                onLostPointerCapture={() => finish(false)}><Icon name="grip" /></button>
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

export function PlaceDetails({ place, days, editable, online, location, edit, relocate, move, remove, children }: {
  place: PlaceEntry, days: DayEntry[], editable: boolean, online: boolean,
  location?: LocationResult,
  edit: () => void, relocate: () => void, move: (id: string | null) => void, remove: () => Promise<void>,
  children?: ReactNode,
}) {
  const [moving, setMoving] = useState(false)
  const [dayId, setDayId] = useState('')
  const [removing, setRemoving] = useState(false)
  const [deleteMessage, setDeleteMessage] = useNetworkMessage()
  const lodging = place.category === 'lodging'
  const alternatives = days.filter(day => day.id !== place.dayId)

  async function removePlace() {
    if (!navigator.onLine) { setDeleteMessage(offlineHint); return }
    if (!window.confirm(`確定刪除「${place.name}」及其照片、連線與方案？`)) return
    setDeleteMessage('')
    setRemoving(true)
    try { await remove() }
    catch (error) {
      setDeleteMessage(error instanceof PlaceTooLargeToDelete
        ? `「${place.name}」的照片與路線資料太多，無法一次刪除。請先逐張刪除照片或刪除部分連線，再刪除地點。`
        : `無法刪除「${place.name}」，請確認網路後再試一次。`)
    } finally { setRemoving(false) }
  }
  return <section className="place-detail" aria-label="地點詳情">
    <dl>
      <dt>分類</dt><dd>{categoryLabels[place.category]}</dd>
      {location && <><dt>位置</dt><dd>
        {location.address || `${location.lat.toFixed(6)}, ${location.lng.toFixed(6)}`}
        <br /><small>{location.source}{location.adjusted && '（已微調）'}
          {location.address && <> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></>}
        </small>
      </dd></>}
      {lodging && <><dt>入住</dt><dd>{place.checkInDate ?? '未填'}</dd><dt>退房</dt><dd>{place.checkOutDate ?? '未填'}</dd></>}
      <dt>預計時間</dt><dd>{place.plannedTime ?? '未填'}</dd>
      <dt>停留時間</dt><dd>{place.stayMinutes === null ? '未填' : place.stayMinutes + ' 分鐘'}</dd>
      <dt>營業時間</dt><dd>{place.hours || '未填'}</dd>
      <dt>票價</dt><dd>{place.price || '未填'}</dd>
      <dt>備註</dt><dd className="place-note">{place.note || '未填'}</dd>
      <dt>連結</dt><dd>{place.links.length ? <ul>{place.links.map((link, index) => <li key={index}>
        <a href={/^https?:\/\//.test(link.url) ? link.url : undefined} target="_blank" rel="noreferrer">{link.label || link.url}</a>
      </li>)}</ul> : '未填'}</dd>
    </dl>
    <a className="map-link" href={googleLink(place)} target="_blank" rel="noreferrer">在 Google Maps 開啟</a>
    {editable && (moving && !lodging ? <form onSubmit={event => {
      event.preventDefault()
      if (dayId && alternatives.some(day => day.id === dayId)) { move(dayId); setMoving(false) }
    }}>
      <label>移到其他天<select required value={dayId} onChange={event => setDayId(event.target.value)}>
        <option value="">選擇天數</option>{alternatives.map(day => <option key={day.id} value={day.id}>{dayLabel(day)}</option>)}
      </select></label>
      <div className="buttons"><button type="button" onClick={() => setMoving(false)}>取消</button><button className="primary">移動</button></div>
    </form> : <div className="buttons">
      <button onClick={edit}>編輯</button>
      {!lodging && alternatives.length > 0 && <button onClick={() => { setDayId(''); setMoving(true) }}>移到其他天</button>}
      {!candidate(place, days) && <button onClick={() => move(null)}>移到候選清單</button>}
      <button className={!online ? 'needs-network' : ''} aria-disabled={!online} title={!online ? offlineHint : undefined} onClick={relocate}>重新定位</button>
      <button className={!online ? 'needs-network' : ''} disabled={removing} aria-disabled={!online}
        onClick={() => void removePlace()}>刪除地點</button>
    </div>)}
    {deleteMessage && <p role="status">{deleteMessage}</p>}
    {children}
  </section>
}
