export function pendingAction<T>(onWait: (target: T | undefined) => void) {
  let busy = false
  return async (operation: () => Promise<void>, target?: T) => {
    if (busy) return
    busy = true
    const timer = target === undefined ? undefined : setTimeout(() => onWait(target), 15_000)
    try {
      await operation()
    } finally {
      clearTimeout(timer)
      onWait(undefined)
      busy = false
    }
  }
}
