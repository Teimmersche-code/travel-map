// Firebase queues network toggles in invocation order. Invalidate in-flight
// token checks when connectivity changes so stale completions cannot reopen it.
export const retryDelay = (attempt: number) => [2000, 5000, 15000, 30000][attempt] ?? 60000

export type ReconnectStep = 'pause' | 'token' | 'resume'

export function createReconnect(ops: {
  online: () => boolean
  leaving?: () => boolean
  pause: () => Promise<void>
  token: () => Promise<void>
  resume: () => Promise<void>
  ready: () => void
  failed: (error: unknown) => void
  step?: (step: ReconnectStep, completed: boolean) => void
  aborted?: (reason: 'offline' | 'superseded') => void
}) {
  let generation = 0
  let retry: ReturnType<typeof setTimeout> | undefined
  function reconnect(attempt = 0) {
    const current = ++generation
    clearTimeout(retry)
    if (ops.leaving?.()) return Promise.resolve()
    function valid() {
      if (ops.leaving?.()) return false
      const reason = current !== generation ? 'superseded' : !ops.online() ? 'offline' : undefined
      if (reason) ops.aborted?.(reason)
      return reason === undefined
    }
    async function run() {
      ops.step?.('pause', false)
      await ops.pause()
      ops.step?.('pause', true)
      if (!valid()) return
      ops.step?.('token', false)
      await ops.token()
      ops.step?.('token', true)
      if (!valid()) return
      ops.step?.('resume', false)
      await ops.resume()
      ops.step?.('resume', true)
      if (valid()) ops.ready()
    }
    return run().catch(error => {
      if (!valid()) return
      ops.failed(error)
      retry = setTimeout(() => void reconnect(attempt + 1), retryDelay(attempt))
    })
  }
  return reconnect
}
