import { lazy, useEffect, useState, type ComponentType } from 'react'
import { confirmExit, leavePage } from '../navigation'
import { offlineHint, useOnline } from '../trips/online'
import { ActionButton, WarningLine } from './controls'

export function ReloadNotice() {
  const [failed, setFailed] = useState(false)
  const online = useOnline()
  useEffect(() => {
    const onFailure = () => { if (navigator.onLine) setFailed(true) }
    window.addEventListener('vite:preloadError', onFailure)
    return () => window.removeEventListener('vite:preloadError', onFailure)
  }, [])
  if (!failed || !online) return null
  return <div className="database-warning">
    <WarningLine>App 有新版本，請重新載入。</WarningLine>
    <ActionButton onClick={() => confirmExit(() => void leavePage(location.href, { replace: true }))}>重新載入</ActionButton>
  </div>
}

// Vite reports a missing chunk before rejecting the import. Contain that
// rejection so the rest of the screen and its navigation stay available.
export function lazyScreen<P extends object>(load: () => Promise<{ default: ComponentType<P> }>, offline = offlineHint) {
  function Unavailable() {
    const online = useOnline()
    return online ? null : <WarningLine>{offline}</WarningLine>
  }
  return lazy(async () => {
    try { return await load() }
    catch (error) {
      if (!(error instanceof TypeError) && !(error instanceof Error && /preload CSS/.test(error.message))) throw error
      return { default: Unavailable }
    }
  })
}
