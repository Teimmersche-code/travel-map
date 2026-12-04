import type { Region } from '../model'

export const regionLimit = 10
const keys = ['name', 'bbox', 'file', 'sizeBytes', 'builtAt']
const isoTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/

function validFile(value: unknown): boolean {
  if (typeof value !== 'string' || !value.startsWith('/tiles/') || !value.endsWith('.pmtiles') || /[?#\\]/.test(value)) return false
  try {
    const path = decodeURIComponent(value)
    return !path.includes('..') && !path.includes('\\')
  } catch { return false }
}

function validTime(value: unknown): boolean {
  if (typeof value !== 'string' || !isoTime.test(value) || !Number.isFinite(Date.parse(value))) return false
  const [year, month, day] = value.slice(0, 10).split('-').map(Number)
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

export function isRegion(value: unknown): value is Region {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const region = value as Record<string, unknown>
  if (Object.keys(region).length !== keys.length || !keys.every(key => Object.hasOwn(region, key))) return false
  const { name, bbox, file, sizeBytes, builtAt } = region
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every(Number.isFinite)) return false
  const [west, south, east, north] = bbox
  return west >= -180 && west < east && east <= 180 && south >= -90 && south < north && north <= 90
    && typeof name === 'string' && !!name.trim() && [...name].length <= 100
    && validFile(file)
    && typeof sizeBytes === 'number' && Number.isSafeInteger(sizeBytes) && sizeBytes > 0
    && validTime(builtAt)
}
export function isRegionList(value: unknown): value is Region[] {
  return Array.isArray(value) && value.length <= regionLimit && value.every(isRegion)
    && new Set(value.map(region => region.file)).size === value.length
}

