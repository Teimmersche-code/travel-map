import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ActionButton, BottomSheet, CardAction, GroupCard, MoreMenu, WarningLine } from '../ui/controls'
import { isDatabaseClosingError } from '../navigation'
import { ServerWait, useAction } from '../trips/ui'
import { formatDate } from '../ui/date-label'
import type { PlaceEntry } from '../places/data'
import { placeGroups } from '../places/itinerary'
import { dayPlaces, deleteDay, watchDays } from './data'
import { duplicateDates, sortedDays, type DayEntry } from './schedule'

export type DayFilter = { kind: 'all' | 'candidates' } | { kind: 'day', id: string }

export function useDays(tripId: string) {
  const [days, setDays] = useState<DayEntry[]>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(0)
  useEffect(() => watchDays(tripId, (days, count) => { setDays(sortedDays(days)); setPending(count) },
    retrying => setError(retrying ? '正在重新連線讀取每天的安排…' : '')), [tripId])
  return { days, error, pending }
}

function DayLabel({ day }: { day: DayEntry }) {
  return <>
    <span className="day-dot" style={{ '--day-color': day.color } as CSSProperties} />
    {day.date && <time className="day-label-date" dateTime={day.date}>{formatDate(day.date)}</time>}
    <span className="day-label-title">{day.title}</span>
  </>
}

function ConflictButton({ day, open }: { day: DayEntry; open: (day: DayEntry) => void }) {
  return <ActionButton variant="icon" className="day-conflict-button" aria-label={`日期重複 · ${day.title}`}
    onClick={() => open(day)}>⚠</ActionButton>
}

export function DayTabs({ days, filter, remembered, choose, overview, conflict }: {
  days: DayEntry[]; filter: DayFilter; remembered?: string; choose: (filter: DayFilter) => void;
  overview: () => void; conflict: (day: DayEntry) => void;
}) {
  const active = filter.kind === 'day'
  const index = Math.max(0, days.findIndex(day => day.id === (active ? filter.id : remembered)))
  const day = days[index]
  if (!day) return null
  const jump = (index: number) => choose({ kind: 'day', id: days[index].id })
  return <nav className="day-tabs" aria-label="切換日期">
    <ActionButton aria-pressed={filter.kind === 'all'} onClick={() => choose({ kind: 'all' })}>全部</ActionButton>
    <div className="day-middle" data-selected={active || undefined}>
      {active && <ActionButton variant="icon" className="day-step" aria-label="前一天" disabled={index === 0} onClick={() => jump(index - 1)}>‹</ActionButton>}
      <ActionButton className="day-middle-label" aria-pressed={active} aria-haspopup={active ? 'dialog' : undefined}
        onClick={active ? overview : () => jump(index)}><DayLabel day={day} /></ActionButton>
      {day.date && duplicateDates(days).has(day.date) && <ConflictButton day={day} open={conflict} />}
      {active && <ActionButton variant="icon" className="day-step" aria-label="後一天" disabled={index === days.length - 1} onClick={() => jump(index + 1)}>›</ActionButton>}
    </div>
    <ActionButton aria-pressed={filter.kind === 'candidates'} onClick={() => choose({ kind: 'candidates' })}>候選</ActionButton>
  </nav>
}

export function DayOverview({ days, places, selected, editing, online, creating, addFeedback, close, choose, add, edit, remove, conflict }: {
  days: DayEntry[]; places: PlaceEntry[]; selected?: string; editing: boolean; online: boolean; creating: boolean;
  close: () => void; choose: (day: DayEntry) => void; add: () => void; edit: (day: DayEntry) => void;
  remove: (day: DayEntry) => void; conflict: (day: DayEntry) => void;
  addFeedback?: ReactNode;
}) {
  const duplicates = duplicateDates(days)
  const [pressed, setPressed] = useState<string>()
  const pressTimer = useRef<number>(undefined)
  const tapTimer = useRef<number>(undefined)
  useEffect(() => () => {
    window.clearTimeout(pressTimer.current)
    window.clearTimeout(tapTimer.current)
  }, [])
  function cancelPress() {
    window.clearTimeout(pressTimer.current)
    setPressed(undefined)
  }
  const counts = new Map(placeGroups(places, days, { kind: 'all' }).flatMap(group =>
    group.day ? [[group.day.id, group.rows.length] as const] : []))
  const groups = [
    { label: '已排日期', rows: days.filter(day => day.date) },
    { label: '未排日期', rows: days.filter(day => !day.date) },
  ]
  return <BottomSheet className="day-overview" title="每一天" close={close} dragContent>
    {groups.map(({ label, rows }) => rows.length > 0 && <GroupCard key={label} title={label} rows>
      {rows.map(day => <div className="day-overview-row" data-selected={selected === day.id || undefined} key={day.id}>
        <ActionButton className="day-overview-select" aria-current={selected === day.id || undefined}
          data-pressed={pressed === day.id || undefined}
          onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0) return
            cancelPress()
            pressTimer.current = window.setTimeout(() => setPressed(day.id), 100)
          }}
          onPointerMove={cancelPress} onPointerCancel={cancelPress} onPointerLeave={cancelPress} onPointerUp={cancelPress}
          onClick={event => {
            if (!event.detail) return choose(day)
            // A quick tap ends before the delay. Show feedback briefly before closing.
            window.clearTimeout(tapTimer.current)
            setPressed(day.id)
            tapTimer.current = window.setTimeout(() => choose(day), 75)
          }}>
          <DayLabel day={day} />
          <small>{counts.get(day.id) ?? 0} 個</small>
        </ActionButton>
        {day.date && duplicates.has(day.date) && <ConflictButton day={day} open={conflict} />}
        {editing && <MoreMenu inline label={`${day.title}的操作`}>
          <button type="button" onClick={() => edit(day)}>編輯</button>
          <button type="button" className="danger" disabled={!online} onClick={() => remove(day)}>刪除{!online && <small>需要網路</small>}</button>
        </MoreMenu>}
      </div>)}
    </GroupCard>)}
    {editing && <GroupCard rows><CardAction add disabled={!online || creating} onClick={add}>
      ＋ 新增一天{!online && <small>需要網路</small>}
    </CardAction>{addFeedback}</GroupCard>}
  </BottomSheet>
}

export function DeleteDaySheet({ tripId, uid, day, online, close, deleted }: {
  tripId: string; uid: string; day: DayEntry; online: boolean; close: () => void; deleted: () => void;
}) {
  const [places, setPlaces] = useState<Awaited<ReturnType<typeof dayPlaces>>>()
  const action = useAction()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    void dayPlaces(tripId, day.id).then(result => {
      if (active) setPlaces(result)
    }, error => {
      if (active && !isDatabaseClosingError(error)) setError('無法讀取這天的地點，請確認網路後重試。')
    })
    return () => { active = false }
  }, [tripId, day.id])

  function remove() {
    if (!places || !online || action.busy) return
    setError('')
    void action.run(async () => {
      await deleteDay(tripId, day.id, uid, places)
      deleted()
    }, reason => {
      setPlaces(undefined)
      return reason instanceof Error && reason.message === 'places-changed' ?
        '當日地點已變更，請重新確認後刪除。' : '無法刪除這天，請確認網路與權限。'
    }, 'submit')
  }
  return <BottomSheet title="刪除這天？" close={() => { if (!action.busy) close() }} hideClose>
    {places ? places.size > 0 && <p>這天的 {places.size} 個地點會移到候選。</p> :
      !(error || action.error) && <p role="status">正在讀取這天的地點…</p>}
    {(error || action.error) && <WarningLine>{error || action.error}</WarningLine>}
    <GroupCard rows>
      <CardAction destructive disabled={!places || !online || action.busy} onClick={remove}>
        刪除{!online && <small>需要網路</small>}
      </CardAction>
      <ServerWait action={action} />
      <CardAction disabled={action.busy} onClick={close}>取消</CardAction>
    </GroupCard>
  </BottomSheet>
}
