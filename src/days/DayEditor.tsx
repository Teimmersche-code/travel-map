import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import type { Day } from '../model'
import { ActionButton, BottomSheet, CardAction, FinePrint, GroupCard, WarningLine } from '../ui/controls'
import { dateInputValue, formatDate } from '../ui/date-label'
import { useFormDismiss } from '../ui/form-dismiss'
import { dayColors, defaultDayDate, planDayDate, type DayEntry, type DisplacedDay } from './schedule'

import { DateCalendar, type TripDates } from '../ui/DateCalendar'

export function DayEditor({ trip, days, day, openedDay: initial, online, close, save }: {
  trip: TripDates; days: DayEntry[]; day?: DayEntry; openedDay?: DayEntry; online: boolean; close: () => void;
  save: (value: Day, existing?: DayEntry, displaced?: DisplacedDay) => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [date, setDate] = useState(() => initial ? initial.date : defaultDayDate(days, trip.startDate))
  const [color, setColor] = useState(() => initial?.color ?? dayColors.find(color => !days.some(day => day.color === color)) ??
    dayColors[days.length % dayColors.length])
  const [month, setMonth] = useState('')
  const [confirming, setConfirming] = useState(false)
  const editorId = useId()
  const calendarId = useId()
  const input = useRef<HTMLInputElement>(null)
  const dateButton = useRef<HTMLButtonElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const dismiss = useFormDismiss({ title, date, color })
  const currentDate = day && date === initial?.date ? day.date : date
  const { blocked, displaced } = planDayDate(days, currentDate, day)
  const canSubmit = !!title.trim() && !blocked && (initial ? !!day : online)

  useLayoutEffect(() => {
    const viewport = window.visualViewport
    const sheet = form.current?.closest<HTMLElement>('.day-editor')
    if (!viewport || !sheet) return
    const resize = () => {
      sheet.style.setProperty('--day-editor-available', `${viewport.height}px`)
      sheet.style.setProperty('--day-editor-bottom', `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`)
    }
    resize()
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', resize)
    return () => {
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', resize)
    }
  }, [])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!canSubmit) return
    if (displaced) {
      input.current?.blur()
      setConfirming(true)
      return
    }
    commit()
  }

  function commit() {
    if (!canSubmit) return
    save({
      title: day && title === initial?.title ? day.title : title.trim(),
      color: day && color === initial?.color ? day.color : color,
      date: currentDate,
      order: day?.order ?? days.reduce((max, next) => Math.max(max, next.order), -1) + 1,
    }, day, displaced)
  }

  function chooseDate(date: string | null) {
    setDate(date)
    setMonth('')
    dateButton.current?.focus({ preventScroll: true })
  }

  return <>
    <BottomSheet title={initial ? '編輯這天' : '新增一天'} className="day-editor" close={() => dismiss.request(close)}
      initialFocus={initial ? undefined : input}
      formAction={{ formId: editorId, label: initial ? '儲存' : '新增', disabled: !canSubmit }}>
      <form ref={form} id={editorId} onSubmit={submit}>
        <GroupCard rows>
          <label className="ui-field-row"><input ref={input} required maxLength={100} aria-label="標題"
            placeholder="標題，例：市區散步" value={title} onChange={event => setTitle(event.target.value)} /></label>
          <div className="day-palette" role="group" aria-label="代表色">
            <span>代表色</span>
            <div className="day-palette-colors">{dayColors.map((option, index) =>
              <button key={option} type="button" aria-pressed={color === option} aria-label={`代表色 ${index + 1}`}
                style={{ '--day-color': option } as CSSProperties} onClick={() => setColor(option)} />)}</div>
          </div>
          <ActionButton ref={dateButton} className="day-date-field" aria-expanded={!!month} aria-controls={month ? calendarId : undefined} onClick={() => {
            input.current?.blur()
            setMonth(month ? '' : (currentDate ?? trip.startDate ?? dateInputValue(new Date())).slice(0, 7))
          }}><span>日期</span><span>{currentDate ? formatDate(currentDate) : '未定'} <span aria-hidden="true">›</span></span></ActionButton>
          {month && <DateCalendar id={calendarId} month={month} changeMonth={setMonth} value={currentDate}
            occupied={new Map(days.flatMap(item => item.date && item.id !== day?.id ? [[item.date, item] as const] : []))}
            trip={trip} unsetLabel="未定（之後再排）" choose={chooseDate} />}
          {blocked ? <WarningLine>日期重複，請另選日期或改為未定。</WarningLine> : displaced && currentDate &&
            <FinePrint>{formatDate(currentDate)} 已排「{displaced.day.title}」，{displaced.date ?
              `儲存後兩天互換：它改為 ${formatDate(displaced.date)}` : '儲存後它會改為未定'}</FinePrint>}
        </GroupCard>
        {!online && !initial && <WarningLine>需要網路</WarningLine>}
        {initial && !day && <WarningLine>這天已刪除。</WarningLine>}
      </form>
    </BottomSheet>
    {confirming && displaced && currentDate && <BottomSheet className="discard-sheet"
      title={`${formatDate(currentDate)}已排「${displaced.day.title}」`} hideClose close={() => setConfirming(false)}>
      <p className="day-conflict-description">{displaced.date
        ? `兩天互換日期：「${displaced.day.title}」改為 ${formatDate(displaced.date)}`
        : `「${displaced.day.title}」會改為未定`}</p>
      <GroupCard rows>
        <CardAction disabled={!canSubmit} onClick={commit}>{displaced.date ? '互換並儲存' : '改為未定並儲存'}</CardAction>
        <CardAction onClick={() => {
          setConfirming(false)
          setMonth(currentDate.slice(0, 7))
          dateButton.current?.focus({ preventScroll: true })
        }}>重新選日期</CardAction>
      </GroupCard>
    </BottomSheet>}
    {dismiss.confirmation}
  </>
}
