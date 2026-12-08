import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

const paths = {
  back: 'M19 12H5m7-7-7 7 7 7',
  pencil: 'm14 6 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z',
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

export function ActionButton({ variant = 'secondary', className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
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
  return <TopBar leading={<ActionButton onClick={cancel}>取消</ActionButton>} title={<h1>{title}</h1>}
    actions={<ActionButton variant="primary" type="submit" disabled={disabled}>{submit}</ActionButton>} />
}

export function DateTimeField({ label, type = 'date', value, onChange, required, min, max }: {
  label: string; type?: 'date' | 'time'; value: string; onChange: (value: string) => void;
  required?: boolean; min?: string; max?: string;
}) {
  const id = useId()
  return <div className="date-time-field">
    <label htmlFor={id}>{label}</label>
    <div className="date-time-row">
      <input id={id} type={type} value={value} required={required} min={min} max={max}
        onChange={event => onChange(event.currentTarget.value)} />
      {!required && value && <ActionButton className="clear-date-time" aria-label={`清除${label}`} onClick={() => onChange('')}>清除</ActionButton>}
    </div>
  </div>
}

export function MoreMenu({ label, children, inline = false }: { label: string; children: ReactNode; inline?: boolean }) {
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
    const top = below + element.offsetHeight <= height - 8 ? below : Math.max(8, button.top - 4 - element.offsetHeight)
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

export function GroupCard({ title, children }: { title?: ReactNode; children: ReactNode }) {
  return <section className="ui-group">{title && <h2>{title}</h2>}<div>{children}</div></section>
}

export function WarningLine({ children }: { children: ReactNode }) {
  return <p className="ui-warning" role="alert"><span aria-hidden="true">⚠</span> {children}</p>
}

export function FinePrint({ children }: { children: ReactNode }) {
  return <p className="ui-fine-print">{children}</p>
}

export function BottomSheet({ title, close, children, backLabel }: { title: string; close: () => void; children: ReactNode; backLabel?: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} className="ui-sheet" aria-label={title} onCancel={event => {
    event.preventDefault()
    close()
  }}>
    <div className="ui-sheet-surface">
      <TopBar title={<h2>{title}</h2>} leading={backLabel && <ActionButton variant="icon" aria-label={backLabel} onClick={close}><Icon name="back" /></ActionButton>}
        actions={!backLabel && <ActionButton variant="icon" aria-label="關閉" onClick={close}><Icon name="close" /></ActionButton>} />
      <div className="ui-sheet-content">{children}</div>
    </div>
  </dialog>
}
