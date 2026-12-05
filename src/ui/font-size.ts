export type FontSize = 'small' | 'standard' | 'large'

const key = 'travel-map:font-size'
const sizes = {
  small: { marker: 12, route: 10 },
  standard: { marker: 14, route: 12 },
  large: { marker: 17, route: 15 },
} as const

const listeners = new Set<() => void>()
let current: FontSize = 'standard'

export function readFontSize(): FontSize {
  try {
    const value = localStorage.getItem(key)
    if (value === 'small' || value === 'large') return value
  } catch { /* Storage can be unavailable. */ }
  return 'standard'
}

function applyFontSize(value: FontSize) {
  current = value
  document.documentElement.dataset.fontSize = value
  document.documentElement.style.setProperty('--marker-text-size', `${sizes[value].marker}px`)
  listeners.forEach(listener => listener())
}

export function initFontSize() { applyFontSize(readFontSize()) }

export function setFontSize(value: FontSize) {
  try { localStorage.setItem(key, value) } catch { /* Use the selection for this session. */ }
  applyFontSize(value)
}

export function getFontSize() { return current }
export function getRouteTextSize() { return sizes[current].route }
export function subscribeFontSize(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
