export function fitTopPadding(base: number, map: Pick<DOMRect, 'top' | 'bottom'>, safeAreaBottom: number) {
  const overlap = Math.min(map.bottom, safeAreaBottom) - Math.max(map.top, 0)
  return base + Math.max(0, overlap)
}

export function measureSafeAreaBottom(document: Document) {
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-top:var(--screen-safe-top, env(safe-area-inset-top, 0px))'
  document.body.append(probe)
  try {
    return probe.getBoundingClientRect().bottom
  } finally {
    probe.remove()
  }
}

export function tripFitPadding(map: DOMRect, header: DOMRect, panel: DOMRect, control?: DOMRect) {
  const sidebar = panel.right <= map.left + 1
  const top = sidebar ? 0 : Math.max(0, header.bottom - map.top)
  const bottom = sidebar ? 0 : Math.max(0, map.bottom - panel.top)
  const horizontal = Math.min(46, map.width / 6)
  const right = !sidebar && control ? Math.max(horizontal, Math.min(map.width / 4, map.right - control.left + 18)) : horizontal
  const vertical = Math.min(42, Math.max(0, (map.height - top - bottom) / 4))
  return { left: horizontal, right, top: top + vertical, bottom: bottom + vertical }
}
