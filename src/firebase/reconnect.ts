// Firebase queues network toggles in invocation order. Invalidate in-flight
// token checks when connectivity changes so stale completions cannot reopen it.
export const retryDelay = (attempt: number) => [2000, 5000, 15000, 30000][attempt] ?? 60000

export function createReconnect(ops: {
  online: () => boolean
  pause: () => Promise<void>
  token: () => Promise<void>
  resume: () => Promise<void>
  ready: () => void
  failed: (error: unknown) => void
}) {
  let generation = 0
  let retry: ReturnType<typeof setTimeout> | undefined
  function reconnect(attempt = 0) {
    const current = ++generation
    clearTimeout(retry)
    const valid = () => current === generation && ops.online()
    async function run() {
      await ops.pause()
      if (!valid()) return
      await ops.token()
      if (!valid()) return
      await ops.resume()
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
