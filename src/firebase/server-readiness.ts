const readyPaths = new Map<string, Set<symbol>>()
const listeners = new Set<() => void>()

export function trackServerReadiness(path: string) {
  const key = Symbol(path)
  let ready = false
  return (next: boolean) => {
    if (next === ready) return
    ready = next
    const active = readyPaths.get(path) ?? new Set<symbol>()
    if (ready) active.add(key)
    else active.delete(key)
    if (active.size) readyPaths.set(path, active)
    else readyPaths.delete(path)
    for (const listener of listeners) listener()
  }
}

export async function waitForServerSnapshots(paths: string[], signal: AbortSignal) {
  signal.throwIfAborted()
  await new Promise<void>((resolve, reject) => {
    function cleanup() {
      listeners.delete(check)
      signal.removeEventListener('abort', abort)
    }
    function check() {
      if (paths.every(path => readyPaths.has(path))) { cleanup(); resolve() }
    }
    function abort() { cleanup(); reject(signal.reason) }
    listeners.add(check)
    signal.addEventListener('abort', abort, { once: true })
    check()
  })
}
