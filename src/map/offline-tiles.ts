import type { Region } from '../model'

export function regionsForTile<T extends { region: Region }>(items: readonly T[], z: number, x: number, y: number) {
  const count = 2 ** z
  const latitude = (row: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * row / count))) * 180 / Math.PI
  const west = x / count * 360 - 180, east = (x + 1) / count * 360 - 180
  const south = latitude(y + 1), north = latitude(y)
  return items.filter(({ region: { bbox } }) => bbox[0] < east && bbox[2] > west && bbox[1] < north && bbox[3] > south)
    .sort((a, b) => Date.parse(b.region.builtAt) - Date.parse(a.region.builtAt) || a.region.file.localeCompare(b.region.file))
}
