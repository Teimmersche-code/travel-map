import type { LocationResult } from './search.ts'

async function lookup(key: string, parent: AbortSignal, read: (signal: AbortSignal) => Promise<string | undefined>) {
  const storageKey = 'travel-map/name:' + key
  try {
    const cached = localStorage.getItem(storageKey)
    if (cached !== null) return cached || undefined
  } catch { /* Storage may be unavailable. */ }
  const controller = new AbortController()
  const abort = () => controller.abort()
  parent.throwIfAborted()
  parent.addEventListener('abort', abort, { once: true })
  const timeout = setTimeout(abort, 3000)
  try {
    const value = await read(controller.signal)
    controller.signal.throwIfAborted()
    try { localStorage.setItem(storageKey, value ?? '') } catch { /* The result still works without storage. */ }
    return value
  } catch {
    parent.throwIfAborted()
    return undefined
  } finally {
    clearTimeout(timeout)
    parent.removeEventListener('abort', abort)
  }
}

export async function confirmName(place: LocationResult, signal: AbortSignal): Promise<LocationResult> {
  if (place.chinese || !place.name) return place
  const id = place.wikidata
  if (id && /^Q[1-9]\d*$/.test(id)) {
    const label = await lookup('wikidata/' + id, signal, async signal => {
      const params = new URLSearchParams({ action: 'wbgetentities', ids: id, props: 'labels',
        languages: 'zh-tw|zh-hant|zh', format: 'json', origin: '*' })
      const res = await fetch('https://www.wikidata.org/w/api.php?' + params, {
        signal, credentials: 'omit', headers: { 'Api-User-Agent': 'GuideMap (https://github.com/Teimmersche-code/travel-map)' },
      })
      if (!res.ok) throw new Error('Wikidata unavailable')
      const labels = (await res.json()).entities?.[id]?.labels
      return labels?.['zh-tw']?.value || labels?.['zh-hant']?.value || labels?.zh?.value
    })
    if (label) return { ...place, chinese: (await import('./chinese.ts')).traditional(label) }
  }
  const name = place.translationName
  if (!name || !place.country || !/^[A-Z]{2}$/.test(place.country)) return place
  const language = new Intl.Locale('und-' + place.country).maximize().language
  const translated = await lookup('mymemory/' + language + '/' + name, signal, async signal => {
    const params = new URLSearchParams({ q: name, langpair: language + '|zh-TW' })
    const res = await fetch('https://api.mymemory.translated.net/get?' + params, { signal, credentials: 'omit' })
    if (!res.ok) throw new Error('MyMemory unavailable')
    const data = await res.json()
    if (Number(data.responseStatus) !== 200 || data.quotaFinished) throw new Error('Translation unavailable')
    const text = data.responseData?.translatedText
    return typeof text === 'string' ? text.trim() : undefined
  })
  return translated ? { ...place, chinese: (await import('./chinese.ts')).traditional(translated), machineTranslated: true } : place
}
