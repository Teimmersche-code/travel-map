export function fitTopPadding(base: number, map: Pick<DOMRect, 'top' | 'bottom'>, safeAreaBottom: number) {
  const overlap = Math.min(map.bottom, safeAreaBottom) - Math.max(map.top, 0)
  return base + Math.max(0, overlap)
}

export function measureSafeAreaBottom(document: Document) {
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top, 0px)'
  document.body.append(probe)
  try {
    return probe.getBoundingClientRect().bottom
  } finally {
    probe.remove()
  }
}
