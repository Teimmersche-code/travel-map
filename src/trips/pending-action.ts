import { beginOperation } from '../app-update.ts'

export function pendingAction<T>(onWait: (target: T | undefined) => void, signal?: AbortSignal) {
  let busy = false
  return async (operation: () => Promise<void>, target?: T) => {
    if (busy) return
    busy = true
    const finish = beginOperation()
    const timer = target === undefined ? undefined : setTimeout(() => onWait(target), 15_000)
    const cancel = () => clearTimeout(timer)
    signal?.addEventListener('abort', cancel, { once: true })
    try {
      await operation()
    } finally {
      signal?.removeEventListener('abort', cancel)
      cancel()
      if (!signal?.aborted) onWait(undefined)
      busy = false
      finish()
    }
  }
}
