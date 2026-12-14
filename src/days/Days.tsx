import { useEffect, useState, type CSSProperties, type FormEvent } from 'react'
import type { Day } from '../model'
import type { TripEntry } from '../trips/data'
import { offlineHint, useNetworkMessage } from '../trips/online'
import { dayPlaces, deleteDay, saveDay, watchDays } from './data'
import { dayColors, dayLabel, duplicateDates, occupants, sortedDays, type DayEntry } from './schedule'
import { DateTimeField, FormTopBar, GroupCard, MoreMenu, WarningLine } from '../ui/controls'
import { useFormDismiss, type FormExit } from '../ui/form-dismiss'

export type DayFilter = { kind: 'all' | 'candidates' } | { kind: 'day', id: string }

export function useDays(tripId: string) {
  const [days, setDays] = useState<DayEntry[]>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(0)
  useEffect(() => watchDays(tripId, (days, count) => { setDays(sortedDays(days)); setPending(count) },
    retrying => setError(retrying ? '正在重新連線讀取每天的安排…' : '')), [tripId])
  return { days, error, pending }
}

export function DayTabs({ days, filter, choose, actions, add }: {
  days: DayEntry[], filter: DayFilter, choose: (filter: DayFilter) => void,
  actions?: React.ReactNode; add?: React.ReactNode;
}) {
  const duplicates = duplicateDates(days)
  return <nav className="day-tabs" aria-label="切換日期">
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
    <button aria-pressed={filter.kind === 'candidates'} onClick={() => choose({ kind: 'candidates' })}>候選</button>
    {add}
  </nav>
}

type Editor = 'new' | 'details' | 'schedule'
export function useDayControls({ trip, uid, days, selected, online, editing, choose, reveal, guardExit }: {
  trip: TripEntry, uid: string, days: DayEntry[], selected?: DayEntry, online: boolean, editing: boolean,
  choose: (filter: DayFilter) => void, reveal: () => void, guardExit: FormExit,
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
    void operation().catch(() => setError('無法儲存這天，請重試。'))
  }
  async function remove(day: DayEntry) {
    if (!online) { setError(offlineHint); return }
    setDeleting(true)
    setError('')
    try {
      const places = await dayPlaces(trip.id, day.id)
      if (!window.confirm(`刪除這天？這天的 ${places.size} 個地點會移到候選。`)) return
      await deleteDay(trip.id, day.id, uid, places)
      choose({ kind: 'all' })
    } catch (reason) {
      setError(reason instanceof Error && reason.message === 'places-changed'
        ? '當日地點已變更，請重新確認後刪除。'
        : '無法刪除這天，請確認網路與權限。')
    } finally {
      setDeleting(false)
    }
  }

  const moveToUnscheduled = () => selected && write(() => saveDay(trip.id, { ...selected, date: null }, selected))
  const add = editing && <button type="button" className={!online ? 'needs-network' : ''} aria-disabled={!online} disabled={savingNew} onClick={() => {
    if (online) guardExit(() => open('new')); else { reveal(); setError(offlineHint) }
  }}>{days.length ? '＋ 新增一天' : '＋ 新增第一天'}{!online && <small>需要網路</small>}</button>
  const actions = editing && selected && <MoreMenu inline label="這天的操作">
    <button type="button" onClick={() => guardExit(() => open('details'))}>編輯這天</button>
    <button type="button" onClick={() => guardExit(() => open('schedule'))}>{selected.date ? '改日期' : '排入日期'}</button>
    {selected.date && <button type="button" onClick={() => guardExit(() => { open(); moveToUnscheduled() })}>移回未排日期</button>}
    <button type="button" disabled={deleting} aria-disabled={!online} className={'danger' + (!online ? ' needs-network' : '')}
      onClick={() => guardExit(() => { open(); reveal(); void remove(selected) })}>刪除這天{!online && <small>需要網路</small>}</button>
  </MoreMenu>
  const content = (conflict || editor || error) && <section className="day-controls">
    {conflict && <>
      <p className="day-conflict" role="status">⚠ 有兩天日期相同，請改其中一天的日期或設為未定。</p>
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
    {error && <WarningLine>{error}</WarningLine>}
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
  const dismiss = useFormDismiss({ title, date, color })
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
  if (swap && displaced && matching.length === 1 && !oldDateOccupied) return <><form onSubmit={submit}>
    <p>此日期已有「{displaced.title}」。{day?.date ? '要對調這兩天的日期嗎？' : '對調後，原本那天的日期會改為未定。'}</p>
    <div className="buttons"><button type="button" onClick={() => setSwap(false)}>取消</button><button className="primary">對調</button></div>
  </form>{dismiss.confirmation}</>
  return <><form onSubmit={submit}>
    <FormTopBar title={mode === 'new' ? '新增一天' : mode === 'schedule' ? day?.date ? '改日期' : '排入日期' : '編輯這天'}
      cancel={() => dismiss.request(cancel)} submit={mode === 'new' ? '新增' : '儲存'} disabled={mode !== 'schedule' && !title.trim() ||
        !!displaced && (matching.length > 1 || oldDateOccupied)} />
    <GroupCard rows>{mode !== 'schedule' && <>
      <label className="ui-field-row">標題<input required maxLength={100} value={title} onChange={event => setTitle(event.target.value)} /></label>
      <fieldset className="day-palette"><legend>代表色</legend>{dayColors.map((option, index) => <button
        key={option} type="button" aria-pressed={color === option} aria-label={'代表色 ' + (index + 1)}
        style={{ '--day-color': option } as CSSProperties} onClick={() => setColor(option)} />)}</fieldset>
    </>}
    {dateField && <DateTimeField label={mode === 'new' ? '日期（選填）' : '日期'} required={mode === 'schedule'}
      min={trip.startDate ?? undefined} max={trip.endDate ?? undefined} value={date}
      onChange={value => { setDate(value); setSwap(false) }} />}
    </GroupCard>
    {displaced && (matching.length > 1 || oldDateOccupied) && <WarningLine>日期重複，請另選日期或改為未定。</WarningLine>}
  </form>{dismiss.confirmation}</>
}
