import type { Region } from '../model/index.ts'
import { mapsFileUrl } from './maps-site.ts'
import { isRegion, mapFile, validMapName } from './regions.ts'

export function parseManifest(raw: unknown): Region[] {
  if (!Array.isArray(raw)) throw new Error('地圖清單格式錯誤。')
  const files = new Set<string>()
  return Array.from(raw, item => {
    if (!item || !validMapName(item.name) || item.file !== `${item.name}.pmtiles`) throw new Error('地圖檔名錯誤。')
    const region = { ...item, file: mapFile(item.name) }
    if (!isRegion(region) || region.sizeBytes > 100_000_000 || files.has(region.file)) throw new Error('地圖清單含有無效或重複的檔案。')
    files.add(region.file)
    return region
  })
}

const manifestKey = 'travel-map/maps-manifest'
type SavedManifest = { regions: Region[]; fetchedAt: number }
export type Manifest = { regions: Region[]; fetchedAt: number | null; fresh: boolean }

export function savedManifest(): SavedManifest | undefined {
  try {
    const record = JSON.parse(localStorage.getItem(manifestKey) ?? 'null')
    if (Number.isFinite(record?.fetchedAt) && Array.isArray(record.regions) && record.regions.every(isRegion)) return record
  } catch { /* Device storage is optional. */ }
}

export async function loadManifest(signal?: AbortSignal): Promise<Manifest> {
  signal?.throwIfAborted()
  try {
    if (globalThis.navigator?.onLine !== false) {
      const timeout = AbortSignal.timeout(15_000)
      const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout
      const response = await fetch(mapsFileUrl('manifest.json'), { signal: requestSignal, cache: 'no-cache' })
      if (!response.ok) throw new Error('無法讀取伺服器地圖清單。')
      const latest = { regions: parseManifest(await response.json()), fetchedAt: Date.now() }
      requestSignal.throwIfAborted()
      try { localStorage.setItem(manifestKey, JSON.stringify(latest)) } catch { /* Keep the fresh result usable. */ }
      return { ...latest, fresh: true }
    }
  } catch {
    signal?.throwIfAborted()
  }
  return { ...(savedManifest() ?? { regions: [], fetchedAt: null }), fresh: false }
}

export async function requireFreshManifest(signal?: AbortSignal) {
  const manifest = await loadManifest(signal)
  if (!manifest.fresh) throw new Error('無法讀取伺服器地圖清單。')
  return manifest.regions
}

export const deletedFromHost = (region: Region, manifest: Manifest) =>
  manifest.fresh && !manifest.regions.some(remote => remote.file === region.file)
export function hasUpdate(remote: Region, local: Region) {
  return Date.parse(remote.builtAt) > Date.parse(local.builtAt)
}
const pacific = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' })
export const downloadDay = (time = Date.now()) => pacific.format(time)
export const exceedsDailyBudget = (used: number, next: number) => used + next > 250_000_000
export const formatMB = (bytes: number) => (bytes / 1_000_000).toLocaleString('zh-TW', { maximumFractionDigits: 1 }) + ' MB'

