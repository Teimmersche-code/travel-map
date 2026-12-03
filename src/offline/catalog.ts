import type { Region } from '../model'
import { isRegion } from './regions.ts'

export function parseManifest(raw: unknown): Region[] {
  if (!Array.isArray(raw)) throw new Error('地圖清單格式錯誤。')
  const files = new Set<string>()
  return raw.map(item => {
    if (!item || typeof item.file !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*\.pmtiles$/.test(item.file)) throw new Error('地圖檔名錯誤。')
    const region = { ...item, file: '/tiles/' + item.file }
    if (!isRegion(region) || files.has(region.file)) throw new Error('地圖清單含有無效或重複的檔案。')
    files.add(region.file)
    return region
  })
}
export function hasUpdate(remote: Region, local: Region) {
  return Date.parse(remote.builtAt) > Date.parse(local.builtAt)
}
const pacific = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' })
export const downloadDay = (time = Date.now()) => pacific.format(time)
export const exceedsDailyBudget = (used: number, next: number) => used + next > 250_000_000
export const formatMB = (bytes: number) => (bytes / 1_000_000).toLocaleString('zh-TW', { maximumFractionDigits: 1 }) + ' MB'

