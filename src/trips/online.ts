import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

export const offlineHint = '此功能需要網路'

function subscribe(update: () => void) {
  window.addEventListener('online', update)
  window.addEventListener('offline', update)
  window.addEventListener('pageshow', update)
  document.addEventListener('visibilitychange', update)
  return () => {
    window.removeEventListener('online', update)
    window.removeEventListener('offline', update)
    window.removeEventListener('pageshow', update)
    document.removeEventListener('visibilitychange', update)
  }
}

export function useOnline() {
  return useSyncExternalStore(subscribe, () => navigator.onLine)
}

function withoutOfflineHint(message: string) {
  return message === offlineHint ? '' : message
}

export function clearNetworkMessageOnReconnect(setMessage: (update: (message: string) => string) => void) {
  return subscribe(() => {
    if (navigator.onLine) setMessage(withoutOfflineHint)
  })
}

export function useNetworkMessage() {
  const [message, setMessage] = useState('')
  useEffect(() => clearNetworkMessageOnReconnect(setMessage), [])
  const showMessage = useCallback((next: string) => {
    if (next !== offlineHint || !navigator.onLine) setMessage(next)
  }, [])
  return [message, showMessage] as const
}
