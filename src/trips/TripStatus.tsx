import { useSyncExternalStore } from 'react'
import { DiagnosticsButton } from '../firebase/DiagnosticsPanel'
import { diagnosticsEnabled } from '../firebase/diagnostics'
import { dismissNotice, getNotices, subscribeNotices } from '../firebase/write-notices'
import { ActionButton, Icon } from '../ui/controls'

export function TripStatus({ online, queued, offlineMaps, uid, showDiagnostics }: {
  online: boolean; queued: number; offlineMaps: string; uid: string; showDiagnostics: boolean
}) {
  const failures = useSyncExternalStore(subscribeNotices, () => getNotices(uid))
  const diagnostics = showDiagnostics && diagnosticsEnabled
  if (online && !queued && !failures.length && !diagnostics) return null
  return <aside className="trip-status" aria-label="同步狀態">
    {(!online || queued > 0 || failures.length > 0) && <div className="trip-status-messages">
      {(!online || queued > 0) && <div className="trip-status-updates" role="status">
        {!online && <p><Icon name="offline" />離線 · {offlineMaps}</p>}
        {queued > 0 && <p><Icon name="sync" />有 {queued} 筆未同步變更</p>}
      </div>}
      {!!failures.length && <div className="trip-status-failures">
        {failures.map(failure => <div key={failure.id} className="trip-status-failure">
          <p role="alert"><span aria-hidden="true">⚠</span> 同步失敗 · {failure.label}未儲存（{failure.reason}）</p>
          <ActionButton variant="icon" aria-label="關閉同步失敗通知" onClick={() => dismissNotice(uid, failure.id)}><Icon name="close" /></ActionButton>
        </div>)}
      </div>}
    </div>}
    {diagnostics && <DiagnosticsButton />}
  </aside>
}
