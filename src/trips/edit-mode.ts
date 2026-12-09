const key = 'travel-map:edit-mode'

export function readEditMode() {
  try { return localStorage.getItem(key) === 'true' } catch { return false }
}

export function saveEditMode(editing: boolean) {
  try { localStorage.setItem(key, String(editing)) } catch { /* Keep the current screen usable. */ }
}
