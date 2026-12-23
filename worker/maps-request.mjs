const maxBodyBytes = 16 * 1024
export const kmPerDegree = Math.PI * 6371.0088 / 180

export function validMapName(value) {
  return typeof value === 'string' && value.length <= 40 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
}

function validBounds(bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every(Number.isFinite)) return false
  const [west, south, east, north] = bbox
  if (!(west >= -180 && west < east && east <= 180 && south >= -85.05 && south < north && north <= 85.05)) return false
  const nearestLatitude = south <= 0 && north >= 0 ? 0 : Math.min(Math.abs(south), Math.abs(north))
  return (east - west) * kmPerDegree * Math.cos(nearestLatitude * Math.PI / 180) <= 51 &&
    (north - south) * kmPerDegree <= 51
}

function exactKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
}

function limitedList(value) {
  return Array.isArray(value) && value.length >= 1 && value.length <= 10
}

export function validateMapsRequest(value) {
  if (value?.kind === 'build' && exactKeys(value, ['kind', 'maps']) && limitedList(value.maps)) {
    const maps = []
    const names = new Set()
    for (const map of value.maps) {
      if (!exactKeys(map, ['name', 'label', 'bbox']) || !validMapName(map.name) || names.has(map.name) ||
          typeof map.label !== 'string' || /\p{Cc}/u.test(map.label) || !validBounds(map.bbox)) return null
      const label = map.label.trim()
      if (!label || [...label].length > 40) return null
      names.add(map.name)
      maps.push({ name: map.name, label, bbox: map.bbox })
    }
    return { kind: 'build', maps }
  }
  if (value?.kind === 'delete' && exactKeys(value, ['kind', 'names']) && limitedList(value.names) &&
      value.names.every(validMapName) && new Set(value.names).size === value.names.length) {
    return { kind: 'delete', names: value.names }
  }
  return null
}

export async function readMapsRequest(request) {
  if (!request.body || Number(request.headers.get('Content-Length')) > maxBodyBytes) return null
  const reader = request.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.length
      if (bytes > maxBodyBytes) return null
      text += decoder.decode(value, { stream: true })
    }
    return validateMapsRequest(JSON.parse(text + decoder.decode()))
  } catch {
    return null
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
