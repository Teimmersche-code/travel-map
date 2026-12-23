import type { CSSProperties } from 'react'
import { dateIsSelectable, isTripDate } from './calendar-dates'
import { formatDate } from './date-label'

export type TripDates = { startDate: string | null; endDate: string | null }

export function DateCalendar({ id, month, changeMonth, value, occupied, trip, min, max, choose, unsetLabel = '未定' }: {
  id: string; month: string; changeMonth: (month: string) => void; value: string | null;
  occupied?: ReadonlyMap<string, { title: string; color: string }>; trip?: TripDates; min?: string; max?: string;
  choose: (date: string | null) => void; unsetLabel?: string;
}) {
  const first = new Date(month + '-01T00:00:00Z')
  const last = new Date(first)
  last.setUTCMonth(first.getUTCMonth() + 1, 0)
  const leading = (first.getUTCDay() + 6) % 7
  const [year, monthNumber] = month.split('-').map(Number)
  function stepMonth(step: number) {
    const next = new Date(first)
    next.setUTCMonth(first.getUTCMonth() + step)
    changeMonth(next.toISOString().slice(0, 7))
  }
  return <div className="day-calendar" id={id}>
    <div className="day-calendar-heading">
      <button type="button" className="ui-button ui-icon-button" aria-label="上個月" disabled={month === '0001-01'} onClick={() => stepMonth(-1)}>‹</button>
      <strong aria-live="polite">{year} 年 {monthNumber} 月</strong>
      <button type="button" className="ui-button ui-icon-button" aria-label="下個月" disabled={month === '9999-12'} onClick={() => stepMonth(1)}>›</button>
    </div>
    <div className="day-calendar-grid">
      {[...'一二三四五六日'].map(weekday => <span className="day-weekday" key={weekday} aria-hidden="true">{weekday}</span>)}
      {Array.from({ length: leading }, (_, index) => <span key={`space-${index}`} aria-hidden="true" />)}
      {Array.from({ length: last.getUTCDate() }, (_, index) => {
        const date = month + '-' + String(index + 1).padStart(2, '0')
        const other = occupied?.get(date)
        const duringTrip = isTripDate(date, trip?.startDate, trip?.endDate)
        return <button key={date} type="button" disabled={!dateIsSelectable(date, { min, max })} aria-pressed={value === date} data-trip-date={duringTrip || undefined}
          aria-label={formatDate(date, true) + (other ? `，已排「${other.title}」` : '')} onClick={() => choose(date)}>
          <span>{index + 1}</span>
          {other && <span className="day-dot" style={{ '--day-color': other.color } as CSSProperties} />}
        </button>
      })}
    </div>
    <button type="button" className="ui-button ui-card-action day-calendar-clear" aria-pressed={value === null}
      onClick={() => choose(null)}>{unsetLabel}</button>
  </div>
}
