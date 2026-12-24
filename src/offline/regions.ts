import type { Region } from '../model/index.ts'
import { mapsOrigin } from './maps-site.ts'

export const regionLimit = 10
const keys = ['name', 'bbox', 'file', 'sizeBytes', 'builtAt']
const isoTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/

export function mapFileName(file: unknown): string | undefined {
  if (typeof file !== 'string') return
  const prefix = file.startsWith('/tiles/') ? '/tiles/' : mapsOrigin + '/'
  if (!file.startsWith(prefix)) return
  const name = file.slice(prefix.length)
  if (!name.endsWith('.pmtiles')) return
  const stem = name.slice(0, -'.pmtiles'.length)
  if (validMapName(stem)) return stem
}

export const validMapName = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 40 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)

export const mapFile = (name: string) => `${mapsOrigin}/${name}.pmtiles`

export const validMapLabel = (value: unknown): value is string =>
  typeof value === 'string' && !!value.trim() && !/\p{Cc}/u.test(value) && [...value].length <= 40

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
  const hasLabel = Object.hasOwn(region, 'label')
  if (Object.keys(region).length !== keys.length + Number(hasLabel) ||
      !keys.every(key => Object.hasOwn(region, key)) || (hasLabel && !validMapLabel(region.label))) return false
  const { name, bbox, file, sizeBytes, builtAt } = region
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every(Number.isFinite)) return false
  const [west, south, east, north] = bbox
  return west >= -180 && west < east && east <= 180 && south >= -90 && south < north && north <= 90
    && typeof name === 'string' && !!name.trim() && [...name].length <= 100
    && mapFileName(file) !== undefined
    && typeof sizeBytes === 'number' && Number.isSafeInteger(sizeBytes) && sizeBytes > 0
    && validTime(builtAt)
}
export function isRegionList(value: unknown): value is Region[] {
  return Array.isArray(value) && normalizeRegions(value)?.length === value.length
}

export function normalizeRegions(value: unknown): Region[] | undefined {
  if (!Array.isArray(value)) return
  const regions = new Map<string, Region>()
  for (const region of value) {
    if (!isRegion(region)) return
    const file = mapFile(mapFileName(region.file)!)
    const previous = regions.get(file)
    if (!previous || Date.parse(region.builtAt) > Date.parse(previous.builtAt)) regions.set(file, { ...region, file })
  }
  if (regions.size <= regionLimit) return [...regions.values()]
}

export const regionLabel = (region: Region, remote?: Region) => remote?.label ?? region.label ?? region.name

