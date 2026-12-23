export function createDatabaseStartup() {
  let started = false
  let stalled = false
  const listeners = new Set<() => void>()

  function update(value: boolean) {
    if (stalled === value) return
    stalled = value
    listeners.forEach(listener => listener())
  }

  return {
    async watch(operation: () => Promise<void>) {
      if (started) return operation()
      started = true
      const timer = setTimeout(() => update(true), 10_000)
      try {
        await operation()
      } finally {
        clearTimeout(timer)
        update(false)
      }
    },
    getStalled: () => stalled,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
