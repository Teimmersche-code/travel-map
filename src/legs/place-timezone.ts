import type { Coordinates } from '../places/google-maps.ts'

export async function placeTimezone(place: Coordinates, fallback: string): Promise<string> {
  try {
    const { default: lookup } = await import('@photostructure/tz-lookup')
    const timezone = lookup(place.lat, place.lng)
    // The lookup uses fixed-offset Etc/GMT zones outside geographic timezone boundaries.
    if (/^Etc\/GMT(?:[+-]\d+)?$/.test(timezone)) return fallback
    new Intl.DateTimeFormat('en', { timeZone: timezone })
    return timezone
  } catch {
    return fallback
  }
}
