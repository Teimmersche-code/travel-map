export type CacheClearResult = 'cleared' | 'failed'

const resultKey = 'travel-map:cache-clear-result'
const resultLifetime = 10 * 60 * 1000

export function saveCacheClearResult(result: CacheClearResult) {
  localStorage.setItem(resultKey, JSON.stringify({ result, at: Date.now() }))
}

function takeCacheClearResult(): CacheClearResult | null {
  try {
    const raw = localStorage.getItem(resultKey)
    if (raw === null) return null
    localStorage.removeItem(resultKey)
    const value = JSON.parse(raw) as { result?: unknown; at?: unknown } | null
    if ((value?.result === 'cleared' || value?.result === 'failed') &&
        typeof value.at === 'number' && Number.isFinite(value.at) && Date.now() - value.at <= resultLifetime) {
      return value.result
    }
  } catch {
    // Storage may be unavailable or hold a malformed record.
  }
  return null
}

// Keep the consumed result available to every settings mount in this document.
export const cacheClearResult = takeCacheClearResult()
