import { Fragment, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ComponentPropsWithRef, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react'
import { DateCalendar, type TripDates } from './DateCalendar'
import { dateInputValue, formatDate } from './date-label'

const paths = {
  back: 'M19 12H5m7-7-7 7 7 7',
  chevronDown: 'm6 9 6 6 6-6',
  pencil: 'm14 6 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z',
  check: 'm5 12 4 4L19 6',
  close: 'm6 6 12 12M18 6 6 18',
  search: 'M15 15l5 5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  undo: 'M9 5 3 11l6 6M3 11h12a5 5 0 0 1 0 10',
  routes: 'M7 8h9a3 3 0 1 1 0 6h-8a3 3 0 1 0 0 6h6 M3 8a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M14 20a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  house: 'm3 11 9-8 9 8M5 10v10h5v-5h4v5h5V10',
  offline: 'm3 3 18 18M4 9a12 12 0 0 1 2-1m4-2a13 13 0 0 1 10 3m-14 4a9 9 0 0 1 4-2m4 0a9 9 0 0 1 4 2 M9 17a4 4 0 0 1 6 0m-3 3h.01',
  sync: 'M20 7a8 8 0 0 0-14-2L3 8m0-5v5h5m-4 9a8 8 0 0 0 14 2l3-3m0 5v-5h-5',
  diagnostics: 'M3 12h4l3-6 4 12 3-6h4',
  grip: 'M7 6h.01M7 12h.01M7 18h.01M15 6h.01M15 12h.01M15 18h.01',
} as const

export function Icon({ name }: { name: keyof typeof paths | 'more' }) {
  return <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true">
    {name === 'more' ? [5, 12, 19].map(x => <circle key={x} cx={x} cy="12" r="1.65" fill="currentColor" />)
      : <path d={paths[name]} fill="none" stroke="currentColor" strokeWidth={name === 'grip' ? 3.5 : 1.75}
          strokeLinecap="round" strokeLinejoin="round" />}
  </svg>
}

export function ActionButton({ variant = 'secondary', className, ...props }: ComponentPropsWithRef<'button'> & {
  variant?: 'primary' | 'secondary' | 'small' | 'icon'
}) {
  return <button type="button" {...props} className={['ui-button', variant === 'icon' ? 'ui-icon-button' : `ui-${variant}`, className].filter(Boolean).join(' ')} />
}

export function TopBar({ leading, title, subtitle, actions, className }: {
  leading?: ReactNode; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; className?: string
}) {
  return <header className={['ui-top-bar', className].filter(Boolean).join(' ')}>
    {leading}<div className="ui-top-bar-title">{title}{subtitle && <div className="ui-fine-print">{subtitle}</div>}</div>{actions}
  </header>
}

export function FormTopBar({ title, cancel, submit, disabled }: { title: string; cancel: () => void; submit: string; disabled?: boolean }) {
  return <TopBar className="ui-form-bar" leading={<ActionButton className="ui-text" onClick={cancel}>取消</ActionButton>} title={<h1>{title}</h1>}
    actions={<FormSubmit label={submit} disabled={disabled} />} />
}

function FormSubmit({ label, formId, disabled }: { label: string; formId?: string; disabled?: boolean }) {
  return <ActionButton className="ui-text ui-form-submit" type="submit" form={formId} disabled={disabled}>{label}</ActionButton>
}

type DateField = { label: string; value: string; onChange: (value: string) => void; min?: string; max?: string }

export function DateFields({ fields, trip, paired }: { fields: [DateField, DateField]; trip?: TripDates; paired?: boolean }) {
  const [open, setOpen] = useState<{ index: number; month: string }>()
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const calendarId = useId()
  const calendar = open && <DateCalendar id={calendarId} month={open.month} value={fields[open.index].value || null}
    min={fields[open.index].min} max={fields[open.index].max} trip={trip}
    changeMonth={month => setOpen({ index: open.index, month })} choose={date => {
      fields[open.index].onChange(date ?? '')
      setOpen(undefined)
      buttons.current[open.index]?.focus({ preventScroll: true })
    }} />
  const rows = fields.map(({ label, value }, index) => <Fragment key={label}>
    <DateTimeField label={label} value={value} date={{
      open: open?.index === index, calendarId,
      buttonRef: element => { buttons.current[index] = element },
      toggle: () => {
        const focused = document.activeElement
        if (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) focused.blur()
        setOpen(open?.index === index ? undefined : {
          index, month: (value || fields[1 - index].value || trip?.startDate || dateInputValue(new Date())).slice(0, 7),
        })
      },
    }} />
    {!paired && open?.index === index && calendar}
  </Fragment>)
  return paired ? <div className="place-lodging-dates">{rows}{calendar}</div> : <>{rows}</>
}

type DateFieldControl = {
  open: boolean; calendarId: string; toggle: () => void; buttonRef: (button: HTMLButtonElement | null) => void
}

export function DateTimeField(props: { label: string; value: string } & (
  { date: DateFieldControl } | { type: 'time'; onChange: (value: string) => void }
)) {
  const { label, value } = props
  const id = useId()
  if ('date' in props) {
    const { date } = props
    return <ActionButton ref={date.buttonRef} className="calendar-date-field ui-field-row" onClick={date.toggle}
      aria-expanded={date.open} aria-controls={date.open ? date.calendarId : undefined}>
      <span>{label}</span><span>{value ? formatDate(value) : '未定'} <span aria-hidden="true">›</span></span>
    </ActionButton>
  }
  return <div className="date-time-field ui-field-row">
    <label htmlFor={id}>{label}</label>
    <div className="date-time-row">
      <div className="date-time-value" data-empty={!value}>
        <input id={id} type="time" value={value} onChange={event => props.onChange(event.currentTarget.value)} />
        {!value && <span aria-hidden="true">未定</span>}
      </div>
      {value && <ActionButton className="clear-date-time" aria-label={`清除${label}`} onClick={() => props.onChange('')}>清除</ActionButton>}
    </div>
  </div>
}

export function MoreMenu({ label, title, children, inline = false }: {
  label?: string; title?: ReactNode; children: ReactNode; inline?: boolean
}) {
  const details = useRef<HTMLDetailsElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      const element = details.current
      if (element?.open && !event.composedPath().includes(element)) element.open = false
    }
    function closeOnScroll(event: Event) {
      if (details.current?.open && !event.composedPath().includes(menu.current!)) details.current.open = false
    }
    document.addEventListener('pointerdown', closeOutside)
    window.addEventListener('scroll', closeOnScroll, true)
    window.addEventListener('resize', closeOnScroll)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      window.removeEventListener('scroll', closeOnScroll, true)
      window.removeEventListener('resize', closeOnScroll)
    }
  }, [])
  return <details ref={details} className={'ui-more' + (inline ? ' ui-more-inline' : '')} onToggle={event => {
    const element = menu.current!
    if (!event.currentTarget.open) { element.style.visibility = ''; return }
    const button = event.currentTarget.querySelector('summary')!.getBoundingClientRect()
    const width = document.documentElement.clientWidth
    const height = document.documentElement.clientHeight
    const left = Math.max(8, Math.min(width - 8 - element.offsetWidth, title ? button.left : button.right - element.offsetWidth))
    const below = button.bottom + 4
    const top = below + element.offsetHeight <= height - 8 ? below : Math.max(8, button.top - 4 - element.offsetHeight)
    Object.assign(element.style, { left: `${left}px`, top: `${top}px`, visibility: 'visible' })
  }} onKeyDown={event => {
    if (event.key === 'Escape' && event.currentTarget.open) {
      event.currentTarget.open = false
      event.currentTarget.querySelector('summary')?.focus()
    }
  }}>
    <summary className={title ? 'ui-more-title' : 'ui-button ui-icon-button'} aria-label={label}>
      {title ?? <span className="ui-more-icon"><Icon name="more" /></span>}
    </summary>
    <div className="ui-menu" ref={menu} onClick={event => {
      if ((event.target as Element).closest('button, a')) details.current!.open = false
    }}>{children}</div>
  </details>
}

export function GroupCard({ title, children, rows }: { title?: ReactNode; children: ReactNode; rows?: boolean }) {
  return <section className={'ui-group' + (rows ? ' ui-card-rows' : '')}>{title && <h2>{title}</h2>}<div>{children}</div></section>
}

export function CardAction({ add, destructive, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  add?: boolean; destructive?: boolean
}) {
  return <ActionButton {...props} className={['ui-card-action', add && 'ui-card-add', destructive && 'ui-card-destructive', className].filter(Boolean).join(' ')} />
}

export function WarningLine({ children }: { children: ReactNode }) {
  return <p className="ui-warning" role="alert"><span aria-hidden="true">⚠</span> {children}</p>
}

export function FinePrint({ children }: { children: ReactNode }) {
  return <p className="ui-fine-print">{children}</p>
}

export function BottomSheet({ title, close, children, backLabel, hideClose, formAction, initialFocus, className, dragContent }: {
  title: string; close: () => void; children: ReactNode; backLabel?: string; hideClose?: boolean
  formAction?: { formId: string; label: string; disabled?: boolean; feedback?: ReactNode }
  initialFocus?: RefObject<HTMLElement | null>; className?: string; dragContent?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const titleId = useId()
  const content = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean; offset: number }>(null)
  const suppressClick = useRef(false)
  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    const focus = initialFocus?.current ?? heading.current
    focus?.focus({ preventScroll: true })
    return () => { element?.close() }
  }, [initialFocus])

  function startDrag(event: ReactPointerEvent) {
    if (!event.isPrimary || event.button !== 0 || event.pointerType === 'mouse') return
    suppressClick.current = false
    if (hideClose || (event.target as Element).closest('button')) return
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, offset: 0 }
  }
  function moveDrag(event: ReactPointerEvent<HTMLElement>) {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    const delta = event.clientY - current.y
    if (!current.moved) {
      const across = Math.abs(event.clientX - current.x)
      if (Math.max(Math.abs(delta), across) < 7) return
      if (delta <= across) { drag.current = null; return }
      current.moved = true
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    current.y = event.clientY
    current.offset = Math.max(0, current.offset + delta)
    translate(current.offset)
  }
  function translate(offset: number) {
    surface.current!.dataset.dragging = ''
    dialog.current!.style.setProperty('--sheet-drag', `0 ${offset}px`)
  }
  function release(offset: number, dismiss: boolean) {
    delete surface.current!.dataset.dragging
    dialog.current!.style.removeProperty('--sheet-drag')
    suppressClick.current = dismiss
    if (dismiss && offset >= 56) close()
  }
  function finishDrag(event: ReactPointerEvent, dismiss: boolean) {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    drag.current = null
    if (current.moved) release(current.offset, dismiss)
  }
  const releaseContent = useEffectEvent(release)
  useLayoutEffect(() => {
    const list = content.current
    if (!dragContent || !list) return
    // Decide on the first move. Once the browser owns a scroll, leave its momentum intact.
    let start: Touch | undefined
    let offset: number | undefined
    const finish = (event: TouchEvent) => {
      if (offset !== undefined) releaseContent(offset, event.type === 'touchend')
      start = offset = undefined
    }
    const begin = (event: TouchEvent) => {
      if (event.touches.length !== 1) return finish(event)
      if (list.scrollTop <= 0 && !(event.target as Element).closest('.ui-menu')) start = event.touches[0]
    }
    const move = (event: TouchEvent) => {
      if (!start) return
      const point = event.touches[0]
      const down = point.clientY - start.clientY
      if (offset === undefined && (down <= Math.abs(point.clientX - start.clientX) || list.scrollTop > 0)) {
        start = undefined
        return
      }
      // Some browsers keep events non-cancelable just after a native fling reaches the top.
      if (event.cancelable) event.preventDefault()
      offset = Math.max(0, down)
      translate(offset)
    }
    list.addEventListener('touchstart', begin, { passive: true })
    list.addEventListener('touchmove', move, { passive: false })
    list.addEventListener('touchend', finish)
    list.addEventListener('touchcancel', finish)
    return () => {
      list.removeEventListener('touchstart', begin)
      list.removeEventListener('touchmove', move)
      list.removeEventListener('touchend', finish)
      list.removeEventListener('touchcancel', finish)
    }
  }, [dragContent])
  const dragEvents = {
    onPointerMove: moveDrag,
    onPointerUp: (event: ReactPointerEvent) => finishDrag(event, true),
    onPointerCancel: (event: ReactPointerEvent) => finishDrag(event, false),
    onLostPointerCapture: (event: ReactPointerEvent) => {
      if (event.target === event.currentTarget) finishDrag(event, false)
    },
  }
  return <dialog ref={dialog} className={className ? 'ui-sheet ' + className : 'ui-sheet'} data-hide-close={hideClose || undefined}
    aria-labelledby={titleId} onCancel={event => {
    event.preventDefault()
    close()
  }}>
    <div ref={surface} className="ui-sheet-surface" onClickCapture={event => {
      if (!event.detail || !suppressClick.current) return
      suppressClick.current = false
      event.preventDefault()
      event.stopPropagation()
    }} onPointerDownCapture={() => { suppressClick.current = false }}>
      <div className="ui-sheet-heading" onPointerDown={event => startDrag(event)} {...dragEvents}>
        <TopBar className={formAction && 'ui-form-bar'} title={<h2 id={titleId} ref={heading} tabIndex={-1}>{title}</h2>}
          leading={formAction ? <ActionButton className="ui-text" onClick={close}>取消</ActionButton> :
            backLabel && <ActionButton variant="icon" aria-label={backLabel} onClick={close}><Icon name="back" /></ActionButton>}
          actions={formAction ? <FormSubmit {...formAction} /> :
            !backLabel && !hideClose && <ActionButton variant="icon" className="ui-sheet-close" aria-label="關閉"
            onClick={close}><Icon name="close" /></ActionButton>} />
      </div>
      <div ref={content} className="ui-sheet-content" data-drag-content={dragContent || undefined}>
        {formAction?.feedback}{children}
      </div>
    </div>
  </dialog>
}
