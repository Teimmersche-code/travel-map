import { useRef, useState } from 'react'
import { useNetworkMessage } from './online'
import { isDatabaseClosingError } from '../navigation'

export function useAction() {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useNetworkMessage()
  async function run(operation: () => Promise<void>, failure: string | ((error: unknown) => string)) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError('')
    try { await operation() } catch (error) {
      if (!isDatabaseClosingError(error)) setError(typeof failure === 'function' ? failure(error) : failure)
    }
    finally { running.current = false; setBusy(false) }
  }
  return { run, busy, error, setError }
}

export function ShellHeader() {
  return <header><a href="/">GuideMap</a><a href="/settings">帳號設定</a></header>
}
