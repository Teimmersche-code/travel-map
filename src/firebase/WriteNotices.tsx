import { useSyncExternalStore } from 'react'
import { dismissNotice, getNotices, subscribeNotices } from './write-notices'

export function WriteNotices({ uid }: { uid: string }) {
  const rows = useSyncExternalStore(subscribeNotices, () => getNotices(uid))
  return rows.length ? <aside className="write-notices" aria-label="未儲存的變更">{rows.map(row =>
    <div key={row.id}><span role="alert">{row.label} 未儲存：{row.reason}</span>
      <button onClick={() => dismissNotice(uid, row.id)}>關閉</button></div>)}</aside> : null
}
