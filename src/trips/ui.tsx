import { useLayoutEffect, useState } from 'react'
import { useNetworkMessage } from './online'
import { isDatabaseClosingError } from '../navigation'
import { WarningLine } from '../ui/controls'
import { pendingAction } from './pending-action'

export function useScreenSignal() {
  const [controller] = useState(() => new AbortController())
  useLayoutEffect(() => () => controller.abort(), [controller])
  return controller.signal
}

export function useAction() {
  const signal = useScreenSignal()
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState<string>()
  const [execute] = useState(() => pendingAction(setWaiting, signal))
  const [error, setError] = useNetworkMessage()
  function run(operation: () => Promise<void>, failure: string | ((error: unknown) => string), target?: string) {
    return execute(async () => {
      if (signal.aborted) return
      setBusy(true)
      setError('')
      try { await operation() } catch (error) {
        if (!signal.aborted && !isDatabaseClosingError(error)) setError(typeof failure === 'function' ? failure(error) : failure)
      } finally { if (!signal.aborted) setBusy(false) }
    }, target)
  }
  return { run, busy, waiting, error, setError, signal }
}

export function ServerWait({ action, target = 'submit' }: { action: { waiting?: string }; target?: string }) {
  return action.waiting === target
    ? <WarningLine>還在等伺服器回應，請確認網路連線。網路恢復後會自動完成。</WarningLine>
    : null
}

export function ShellHeader() {
  return <header><a href="/">GuideMap</a><a href="/settings">帳號設定</a></header>
}
