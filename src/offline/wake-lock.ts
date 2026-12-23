export function keepScreenAwake({ wakeLock = navigator.wakeLock, visibility = document } = {}) {
  if (!wakeLock) return () => {}
  let stopped = false
  let pending = false
  let lock: WakeLockSentinel | undefined

  async function acquire() {
    if (stopped || pending || (lock && !lock.released) || visibility.visibilityState !== 'visible') return
    pending = true
    try {
      const next = await wakeLock.request('screen')
      if (stopped || visibility.visibilityState !== 'visible') await next.release()
      else lock = next
    } catch { /* Downloading can continue if the system denies the request. */ }
    finally { pending = false }
  }

  visibility.addEventListener('visibilitychange', acquire)
  void acquire()
  return () => {
    stopped = true
    visibility.removeEventListener('visibilitychange', acquire)
    void lock?.release().catch(() => {})
  }
}
