const storageKey = 'travel-map:tips-seen'

export const tipText = {
  edit: '點右上角的打勾回到檢視。旅伴仍可在自己的裝置編輯。',
  connection: '點方案可看乘車細節。「現在出發」可查接下來的班次。',
  companion: '這是共享行程。行程變更會同步給旅伴。',
}

type Tip = keyof typeof tipText

export function readSeenTips(): Set<Tip> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    if (Array.isArray(value)) return new Set(value.filter((id): id is Tip =>
      typeof id === 'string' && Object.hasOwn(tipText, id)))
  } catch { /* Start with the default when storage is unavailable. */ }
  return new Set()
}

export function dismissTip(seen: ReadonlySet<Tip>, tip: Tip): Set<Tip> {
  const next = new Set([...seen, tip])
  try { localStorage.setItem(storageKey, JSON.stringify([...next])) } catch { /* Dismiss the card in the current workspace. */ }
  return next
}
