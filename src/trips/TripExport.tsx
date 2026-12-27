import { useState } from 'react'
import { CardAction } from '../ui/controls'
import { tripRef } from './data'
import { saveBackup } from './download'
import { offlineHint } from './online'
import type { useAction } from './ui'

export function TripExport({ id, online, action }: { id: string; online: boolean; action: ReturnType<typeof useAction> }) {
  const [file, setFile] = useState<File>()
  const networkProps = { className: online ? '' : 'needs-network', 'aria-disabled': !online }
  return <>
    <CardAction {...networkProps} disabled={action.busy} onClick={() => {
      if (!online || !navigator.onLine) { action.setError(offlineHint); return }
      void action.run(async () => {
        setFile(undefined)
        const { exportTrip } = await import('./trip-transfer')
        action.signal.throwIfAborted()
        const backup = await exportTrip(tripRef(id))
        if (!action.signal.aborted) setFile(backup)
      }, '匯出未完成，請確認網路後再試一次。')
    }}>匯出行程（JSON）{!online && <small>需要網路</small>}</CardAction>
    {file && <CardAction {...networkProps} disabled={action.busy} onClick={() => {
      if (!online || !navigator.onLine) { action.setError(offlineHint); return }
      void action.run(async () => {
        try { await saveBackup(file, action.signal) } catch (error) {
          if (!(error instanceof DOMException && error.name === 'AbortError')) throw error
        }
      }, '無法儲存 JSON，請再試一次。')
    }}>儲存 JSON{!online && <small>需要網路</small>}</CardAction>}
    {file && <p role="status">{file.name}</p>}
  </>
}
