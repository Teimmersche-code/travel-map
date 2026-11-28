import { useEffect, useState } from 'react'

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}

export function cacheRead<T>(key: string): T | undefined {
  try {
    const value = localStorage.getItem(key)
    if (value !== null) return JSON.parse(value)
  } catch { /* The page still works without persistent browser storage. */ }
}

export function cacheWrite(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* Optional local cache. */ }
}

export function normalizeQuery(value: string) {
  return value.trim().replace(/\s+/g, ' ')
}

export function describeRequestError(error: unknown) {
  if (error instanceof DOMException && error.name === 'TimeoutError') return '等待回應逾時'
  return error instanceof TypeError ? '瀏覽器無法讀取回應（CORS 或網路）' :
    error instanceof Error ? error.message : '查詢失敗'
}
