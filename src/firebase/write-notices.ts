import { getAuth } from 'firebase/auth'

type Notice = { id: string; label: string; reason: string }
const storeKey = (uid: string) => 'travel-map:unsaved:' + uid
const lists = new Map<string, Notice[]>()
const empty: Notice[] = []
const subscribers = new Set<() => void>()
export function subscribeNotices(listener: () => void) {
  subscribers.add(listener)
  return () => { subscribers.delete(listener) }
}
export function getNotices(uid: string) {
  if (!uid) return empty
  if (!lists.has(uid)) {
    let rows: Notice[] = []
    try {
      const stored = JSON.parse(sessionStorage.getItem(storeKey(uid)) ?? '[]')
      if (Array.isArray(stored)) rows = stored.filter(n => typeof n?.id === 'string' && typeof n.label === 'string' && typeof n.reason === 'string')
    } catch { /* Retain the in-memory list when storage is unavailable. */ }
    lists.set(uid, rows)
  }
  return lists.get(uid)!
}
function save(uid: string, rows: Notice[]) {
  lists.set(uid, rows)
  try { sessionStorage.setItem(storeKey(uid), JSON.stringify(rows)) } catch { /* In-memory fallback. */ }
  subscribers.forEach(fn => fn())
}
export function dismissNotice(uid: string, id: string) {
  save(uid, getNotices(uid).filter(n => n.id !== id))
}

let lookup: ((path: string) => string | undefined) | undefined
export function registerWriteNames(find: NonNullable<typeof lookup>) {
  lookup = find
  return () => { if (lookup === find) lookup = undefined }
}
const kinds: Record<string, string> = { trips: '行程', days: '天數', places: '地點', legs: '連線', legOptions: '方案', invites: '邀請' }
export function writeTarget(path: string, label?: string) {
  const uid = getAuth().currentUser?.uid
  if (!uid) return
  const parts = path.split('/')
  const kind = parts.length > 2 ? parts[2] : parts[0]
  const id = kind === 'invites' ? parts[3]?.slice(-4) : parts.length % 2 === 0 ? parts.at(-1) : ''
  return { uid, label: label ?? lookup?.(path) ?? [kinds[kind] ?? kind, id].filter(Boolean).join(' ') }
}
export function reportWriteFailure(target: { uid: string; label: string }, error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  const reason = code === 'permission-denied' ? '權限被拒' : code || '寫入失敗'
  save(target.uid, [...getNotices(target.uid), { id: crypto.randomUUID(), label: target.label, reason }])
}
