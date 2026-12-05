import { useEffect, useState, type CSSProperties, type FormEvent } from 'react'
import type { Day } from '../model'
import type { TripEntry } from '../trips/data'
import { offlineHint, useNetworkMessage } from '../trips/online'
import { dayPlaces, deleteDay, saveDay, watchDays } from './data'
import { dayColors, dayLabel, duplicateDates, occupants, sortedDays, type DayEntry } from './schedule'
import { FormTopBar, MoreMenu } from '../ui/controls'

export type DayFilter = { kind: 'all' | 'candidates' } | { kind: 'day', id: string }

export function useDays(tripId: string) {
  const [days, setDays] = useState<DayEntry[]>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(0)
  useEffect(() => watchDays(tripId, (days, count) => { setDays(sortedDays(days)); setPending(count) },
    retrying => setError(retrying ? '天數正在重新連線…' : '')), [tripId])
  return { days, error, pending }
}

export function DayTabs({ days, filter, choose, actions, add }: {
  days: DayEntry[], filter: DayFilter, choose: (filter: DayFilter) => void,
  actions?: React.ReactNode; add?: React.ReactNode;
}) {
  const duplicates = duplicateDates(days)
  return <nav className="day-tabs" aria-label="天數切換">
    <button aria-pressed={filter.kind === 'all'} onClick={() => choose({ kind: 'all' })}>全部</button>
    {days.map(day => {
      const selected = filter.kind === 'day' && filter.id === day.id
      return <div key={day.id} className="day-tab">
        <button className={day.date ? '' : 'unscheduled'} style={{ '--day-color': day.color } as CSSProperties}
          aria-pressed={selected} onClick={() => choose({ kind: 'day', id: day.id })}>
          <span className="day-dot" />{dayLabel(day)}{day.date && duplicates.has(day.date) && <span aria-label="日期重複">⚠</span>}
        </button>{selected && actions}
      </div>
    })}
    <button aria-pressed={filter.kind === 'candidates'} onClick={() => choose({ kind: 'candidates' })}>候選清單</button>
    {add}
  </nav>
}

type Editor = 'new' | 'details' | 'schedule'
export function useDayControls({ trip, uid, days, selected, online, editing, choose, reveal }: {
  trip: TripEntry, uid: string, days: DayEntry[], selected?: DayEntry, online: boolean, editing: boolean,
  choose: (filter: DayFilter) => void, reveal: () => void,
}) {
  const [current, setEditor] = useState<{ kind: Editor; dayId?: string }>()
  const [error, setError] = useNetworkMessage()
  const [deleting, setDeleting] = useState(false)
  const [savingNew, setSavingNew] = useState(false)
  const editor = current?.dayId === selected?.id && editing ? current?.kind : undefined
  const conflict = !!selected?.date && duplicateDates(days).has(selected.date)
  function open(next?: Editor) {
    setError('')
    setEditor(next ? { kind: next, dayId: selected?.id } : undefined)
    if (next) reveal()
  }
  function write(operation: () => Promise<void>) {
    setError('')
    void operation().catch(() => setError('無法儲存天數，請確認行程權限或稍後重試。'))
  }
  async function remove(day: DayEntry) {
    if (!online) { setError(offlineHint); return }
    setDeleting(true)
    setError('')
    try {
      const places = await dayPlaces(trip.id, day.id)
      if (!window.confirm(`確定刪除「${day.title}」？${places.size} 個地點會移到候選清單。`)) return
      await deleteDay(trip.id, day.id, uid, places)
      choose({ kind: 'all' })
    } catch (reason) {
      setError(reason instanceof Error && reason.message === 'places-changed'
        ? '當日地點已變更，請重新確認後刪除。'
        : '無法刪除天數，請確認網路與行程權限後重試。')
    } finally {
      setDeleting(false)
    }
  }

  const moveToUnscheduled = () => selected && write(() => saveDay(trip.id, { ...selected, date: null }, selected))
  const add = editing && <button type="button" className={!online ? 'needs-network' : ''} aria-disabled={!online} disabled={savingNew} onClick={() => {
    if (online) open('new'); else { reveal(); setError(offlineHint) }
  }}>＋ 天數{!online && <small>需要網路</small>}</button>
  const actions = editing && selected && <MoreMenu inline label="天數操作">
    <button type="button" onClick={() => open('details')}>編輯天數</button>
    <button type="button" onClick={() => open('schedule')}>{selected.date ? '改日期' : '排入日期'}</button>
    {selected.date && <button type="button" onClick={moveToUnscheduled}>移回未排日期</button>}
    <button type="button" disabled={deleting} aria-disabled={!online} className={'danger' + (!online ? ' needs-network' : '')}
      onClick={() => { reveal(); void remove(selected) }}>刪除天數{!online && <small>需要網路</small>}</button>
  </MoreMenu>
  const content = (conflict || editor || error) && <section className="day-controls">
    {conflict && <>
      <p className="day-conflict" role="status">⚠ 兩個天數排到同一天，請把其中一個移回未排日期或改日期</p>
      {editing && !editor && <div className="buttons"><button onClick={moveToUnscheduled}>移回未排日期</button>
        <button onClick={() => open('schedule')}>改日期</button></div>}
    </>}
    {editor && <DayEditor key={editor} trip={trip} days={days} mode={editor}
      day={editor === 'new' ? undefined : selected} cancel={() => open()}
      save={(value, displaced) => {
        if (editor === 'new' && !online) { setError(offlineHint); return }
        setEditor(undefined)
        const existing = editor === 'new' ? undefined : selected
        if (!existing) setSavingNew(true)
        write(async () => {
          try { await saveDay(trip.id, value, existing, displaced) }
          finally { if (!existing) setSavingNew(false) }
        })
      }} />}
    {error && <p role="alert">{error}</p>}
  </section>
  return { add, actions, content, reset: () => open() }
}

function DayEditor({ trip, days, day, mode, save, cancel }: {
  trip: TripEntry, days: DayEntry[], day?: DayEntry, mode: Editor,
  save: (day: Day, displaced?: DayEntry) => void, cancel: () => void,
}) {
  const [initial] = useState(day)
  const [title, setTitle] = useState(initial?.title ?? '')
  const [date, setDate] = useState(day?.date ?? '')
  const [color, setColor] = useState(day?.color ?? dayColors.find(color => !days.some(day => day.color === color)) ??
    dayColors[days.length % dayColors.length])
  const [swap, setSwap] = useState(false)
  const dateField = mode === 'schedule' || mode === 'new' && !!(trip.startDate || trip.endDate)
  const matching = dateField && date !== day?.date ? occupants(days, date, day?.id) : []
  const displaced = matching[0]
  const oldDateOccupied = !!day?.date && occupants(days, day.date, day.id).length > 0
  function submit(event: FormEvent) {
    event.preventDefault()
    if (matching.length > 1 || displaced && oldDateOccupied) return
    if (displaced && !swap) { setSwap(true); return }
    const order = day?.order ?? days.reduce((max, next) => Math.max(max, next.order), -1) + 1
    save({
      title: day && (mode === 'schedule' || title === initial?.title) ? day.title : title.trim(),
      color: day && (mode === 'schedule' || color === initial?.color) ? day.color : color,
      date: mode === 'details' ? day?.date ?? null : date || null,
      order,
    }, displaced)
  }
  if (swap && displaced && matching.length === 1 && !oldDateOccupied) return <form onSubmit={submit}>
    <p>此日期已有「{displaced.title}」。{day?.date ? '要對調兩個天數的日期嗎？' : '對調後，原本的天數會移回未排日期。'}</p>
    <div className="buttons"><button type="button" onClick={() => setSwap(false)}>取消</button><button className="primary">對調</button></div>
  </form>
  return <form onSubmit={submit}>
    <FormTopBar title={mode === 'new' ? '新增天數' : mode === 'schedule' ? day?.date ? '改日期' : '排入日期' : '編輯天數'}
      cancel={cancel} submit={mode === 'new' ? '新增' : '儲存'} disabled={mode !== 'schedule' && !title.trim() ||
        !!displaced && (matching.length > 1 || oldDateOccupied)} />
    {mode !== 'schedule' && <>
      <label>標題<input required maxLength={100} value={title} onChange={event => setTitle(event.target.value)} /></label>
      <fieldset className="day-palette"><legend>代表色</legend>{dayColors.map((option, index) => <button
        key={option} type="button" aria-pressed={color === option} aria-label={'代表色 ' + (index + 1)}
        style={{ '--day-color': option } as CSSProperties} onClick={() => setColor(option)} />)}</fieldset>
    </>}
    {dateField && <label>日期{mode === 'new' && '（選填）'}<input type="date" required={mode === 'schedule'}
      min={trip.startDate ?? undefined} max={trip.endDate ?? undefined} value={date}
      onChange={event => { setDate(event.target.value); setSwap(false) }} /></label>}
    {displaced && (matching.length > 1 || oldDateOccupied) && <p role="alert">日期有重複的天數。請選另一個日期，或先移回未排日期。</p>}
  </form>
}
