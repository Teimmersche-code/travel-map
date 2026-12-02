import { segmentModes, type Segment } from '../model/index.ts'
import { MAX_POLYLINE_LENGTH } from './polyline.ts'

const modes = new Set<string>(segmentModes)

function textWithin(value: unknown, limit: number): boolean {
  if (typeof value !== 'string') return false
  // Count Unicode code points when UTF-16 length alone cannot decide the limit.
  return value.length <= limit || (value.length <= 2 * limit && Array.from(value).length <= limit)
}

function optionalText(limit: number) {
  return (value: unknown) => value === null || textWithin(value, limit)
}

function optionalNumber(value: unknown): boolean {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0)
}

const checks = Object.entries({
  mode: value => typeof value === 'string' && modes.has(value),
  line: optionalText(50),
  headsign: optionalText(200),
  fromName: optionalText(200),
  toName: optionalText(200),
  platform: optionalText(20),
  stops: optionalNumber,
  durationMin: optionalNumber,
  distanceM: optionalNumber,
  polyline: value => value !== '' && textWithin(value, MAX_POLYLINE_LENGTH),
} satisfies Record<keyof Segment, (value: unknown) => boolean>)

export function isValidSegments(segments: unknown): segments is Segment[] {
  if (!Array.isArray(segments) || segments.length < 1 || segments.length > 16) return false
  for (const segment of segments) {
    if (segment === null || typeof segment !== 'object' || Array.isArray(segment)) return false
    if (Object.keys(segment).length !== checks.length) return false
    if (!checks.every(([key, check]) => Object.hasOwn(segment, key) && check(segment[key]))) return false
  }
  return true
}
