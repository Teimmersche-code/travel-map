import { useRef, type PointerEvent, type ReactNode, type RefObject } from 'react'

export type PanelHeight = 'collapsed' | 'half' | 'full'
const heights: PanelHeight[] = ['collapsed', 'half', 'full']
const names = { collapsed: '收合', half: '半開', full: '全開' }
const desktop = '(min-width: 900px) and (orientation: landscape)'

export function TripPanel({ panel, height, change, top, children, footer, layer, fixed }: {
  panel: RefObject<HTMLElement | null>; height: PanelHeight; change: (height: PanelHeight) => void;
  top?: ReactNode; children: ReactNode; footer?: ReactNode; layer: string; fixed?: boolean
}) {
  const drag = useRef<{
    id: number; x: number; y: number; sizes: number[]; origin: number; position: number; time: number;
    velocity: number; movedAt: number; active: boolean; root: HTMLElement;
  }>(null)
  const suppressClick = useRef(false)

  function start(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0 || matchMedia(desktop).matches) return
    const panelElement = panel.current
    const root = panelElement?.parentElement
    if (!root || !panelElement) return
    suppressClick.current = false
    const sizes = heights.map(name => panelElement.querySelector<HTMLElement>(`[data-measure=${name}]`)!.offsetHeight)
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, sizes,
      origin: panelElement.offsetHeight, position: event.clientY, time: event.timeStamp, velocity: 0, movedAt: 0, active: false, root }
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    const delta = current.y - event.clientY
    if (!current.active) {
      if (Math.max(Math.abs(delta), Math.abs(event.clientX - current.x)) < 7) return
      if (Math.abs(event.clientX - current.x) >= Math.abs(delta)) { drag.current = null; return }
      current.active = true
      event.currentTarget.setPointerCapture(event.pointerId)
      current.root.dataset.draggingPanel = ''
    }
    if (event.clientY !== current.position) {
      current.velocity = (current.position - event.clientY) / Math.max(1, event.timeStamp - current.time)
      current.movedAt = event.timeStamp
    }
    current.position = event.clientY
    current.time = event.timeStamp
    const size = Math.max(current.sizes[0], Math.min(current.sizes[2], current.origin + delta))
    current.root.style.setProperty('--panel-drag-height', `${size}px`)
  }

  function finish(event: PointerEvent, commit: boolean) {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    drag.current = null
    if (!current.active) return
    const size = panel.current!.offsetHeight
    current.root.style.removeProperty('--panel-drag-height')
    delete current.root.dataset.draggingPanel
    suppressClick.current = commit
    if (!commit) return
    const nearest = current.sizes.reduce((best, next, index) =>
      Math.abs(next - size) < Math.abs(current.sizes[best] - size) ? index : best, 0)
    const from = heights.indexOf(height)
    const flick = event.timeStamp - current.movedAt <= 100 && Math.abs(current.velocity) >= .55
    const direction = Math.sign(current.velocity)
    const target = flick && direction * (nearest - from) <= 0 ? from + direction : nearest
    change(heights[Math.max(0, Math.min(heights.length - 1, target))])
  }

  return <aside ref={panel} className="trip-panel" aria-label="行程安排" data-layer={layer}>
    {heights.map(name => <div key={name} className="panel-measure" data-measure={name} aria-hidden="true" />)}
    {!fixed && <div className="trip-panel-top" onPointerDown={start} onPointerMove={move} onPointerUp={event => finish(event, true)}
      onPointerCancel={event => finish(event, false)} onLostPointerCapture={event => {
        if (event.target === event.currentTarget) finish(event, false)
      }} onPointerLeave={event => {
        if (drag.current && !drag.current.active) finish(event, false)
      }} onClickCapture={event => {
        if (event.detail > 0 && suppressClick.current) { suppressClick.current = false; event.stopPropagation(); event.preventDefault() }
      }}>
      <button className="panel-grip" type="button" aria-label={`面板高度：${names[height]}，切換高度`}
        aria-controls="trip-panel-content" aria-expanded={height !== 'collapsed'}
        onClick={() => change(heights[(heights.indexOf(height) + 1) % heights.length])}
        onKeyDown={event => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          event.preventDefault()
          const step = event.key === 'ArrowUp' ? 1 : -1
          change(heights[Math.max(0, Math.min(heights.length - 1, heights.indexOf(height) + step))])
        }}><span aria-hidden="true" /></button>
      {top}
    </div>}
    <div id="trip-panel-content" className="trip-panel-scroll">{children}</div>
    {footer && <footer className="trip-panel-footer">{footer}</footer>}
  </aside>
}
