import { useEffect, useId, useLayoutEffect, useRef, type ButtonHTMLAttributes, type ComponentPropsWithRef, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react'

const paths = {
  back: 'M19 12H5m7-7-7 7 7 7',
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

export function DateTimeField({ label, type = 'date', value, onChange, required, min, max }: {
  label: string; type?: 'date' | 'time'; value: string; onChange: (value: string) => void;
  required?: boolean; min?: string; max?: string;
}) {
  const id = useId()
  return <div className="date-time-field ui-field-row">
    <label htmlFor={id}>{label}</label>
    <div className="date-time-row">
      <div className="date-time-value" data-empty={!value}>
        <input id={id} type={type} value={value} required={required} min={min} max={max}
          onChange={event => onChange(event.currentTarget.value)} />
        {!value && <span aria-hidden="true">未定</span>}
      </div>
      {!required && value && <ActionButton className="clear-date-time" aria-label={`清除${label}`} onClick={() => onChange('')}>清除</ActionButton>}
    </div>
  </div>
}

export function MoreMenu({ label, children, inline = false, upwards = false }: { label: string; children: ReactNode; inline?: boolean; upwards?: boolean }) {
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
    const button = event.currentTarget.getBoundingClientRect()
    const width = document.documentElement.clientWidth
    const height = document.documentElement.clientHeight
    const left = Math.max(8, Math.min(width - 8 - element.offsetWidth, button.right - element.offsetWidth))
    const below = button.bottom + 4
    const top = !upwards && below + element.offsetHeight <= height - 8 ? below : Math.max(8, button.top - 4 - element.offsetHeight)
    Object.assign(element.style, { left: `${left}px`, top: `${top}px`, visibility: 'visible' })
  }} onKeyDown={event => {
    if (event.key === 'Escape' && event.currentTarget.open) {
      event.currentTarget.open = false
      event.currentTarget.querySelector('summary')?.focus()
    }
  }}>
    <summary className="ui-button ui-icon-button" aria-label={label}><Icon name="more" /></summary>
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
  formAction?: { formId: string; label: string; disabled?: boolean }
  initialFocus?: RefObject<HTMLElement | null>; className?: string; dragContent?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const titleId = useId()
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean; offset: number; scroll?: HTMLElement }>(null)
  const suppressClick = useRef(false)
  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    const focus = initialFocus?.current ?? heading.current
    focus?.focus({ preventScroll: true })
    return () => { element?.close() }
  }, [initialFocus])

  function startDrag(event: ReactPointerEvent, scroll?: HTMLElement) {
    if (!event.isPrimary || event.button !== 0 || event.pointerType === 'mouse') return
    suppressClick.current = false
    if (hideClose || (event.target as Element).closest(scroll ? '.ui-menu' : 'button')) return
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, offset: 0, scroll }
  }
  function moveDrag(event: ReactPointerEvent<HTMLElement>) {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    const delta = event.clientY - current.y
    if (!current.moved) {
      const across = Math.abs(event.clientX - current.x)
      if (Math.max(Math.abs(delta), across) < 7) return
      if (Math.abs(delta) <= across || (!current.scroll && delta < 0)) { drag.current = null; return }
      current.moved = true
      event.currentTarget.setPointerCapture(event.pointerId)
      surface.current!.dataset.dragging = ''
    }
    current.y = event.clientY
    // First scroll the list to its top, then apply the remaining motion to the sheet.
    const position = (current.scroll?.scrollTop ?? 0) - current.offset - delta
    current.offset = Math.max(0, -position)
    if (current.scroll) current.scroll.scrollTop = Math.max(0, position)
    dialog.current!.style.setProperty('--sheet-drag', `0 ${current.offset}px`)
  }
  function finishDrag(event: ReactPointerEvent, dismiss: boolean) {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    drag.current = null
    delete surface.current!.dataset.dragging
    dialog.current!.style.removeProperty('--sheet-drag')
    suppressClick.current = dismiss && current.moved
    if (dismiss && current.offset >= 56) close()
  }
  const dragEvents = {
    onPointerMove: moveDrag,
    onPointerUp: (event: ReactPointerEvent) => finishDrag(event, true),
    onPointerCancel: (event: ReactPointerEvent) => finishDrag(event, false),
    onLostPointerCapture: (event: ReactPointerEvent) => {
      if (event.target === event.currentTarget) finishDrag(event, false)
    },
  }
  return <dialog ref={dialog} className={className ? 'ui-sheet ' + className : 'ui-sheet'} aria-labelledby={titleId} onCancel={event => {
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
      <div className="ui-sheet-content" data-drag-content={dragContent || undefined}
        {...(dragContent ? { ...dragEvents, onPointerDown: event => startDrag(event, event.currentTarget) } : {})}>{children}</div>
    </div>
  </dialog>
}
