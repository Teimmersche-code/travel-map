import type { Region } from '../model'

export const regionLimit = 10
const keys = ['name', 'bbox', 'file', 'sizeBytes', 'builtAt']
const isoTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/

export function isRegion(value: unknown): value is Region {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const region = value as Record<string, unknown>
  if (Object.keys(region).length !== keys.length || !keys.every(key => Object.hasOwn(region, key))) return false
  const { name, bbox, file, sizeBytes, builtAt } = region
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every(Number.isFinite)) return false
  const [west, south, east, north] = bbox
  return west >= -180 && west < east && east <= 180 && south >= -90 && south < north && north <= 90
    && typeof name === 'string' && !!name.trim() && [...name].length <= 100
    && typeof file === 'string' && /^\/tiles\/[a-zA-Z0-9_./-]+\.pmtiles$/.test(file) && !file.includes('..')
    && typeof sizeBytes === 'number' && Number.isSafeInteger(sizeBytes) && sizeBytes > 0
    && typeof builtAt === 'string' && isoTime.test(builtAt) && Number.isFinite(Date.parse(builtAt))
}
export function isRegionList(value: unknown): value is Region[] {
  return Array.isArray(value) && value.length <= regionLimit && value.every(isRegion)
    && new Set(value.map(region => region.file)).size === value.length
}

