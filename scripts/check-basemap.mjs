import { stat } from 'node:fs/promises'
import { precacheGlyphs, spriteFiles } from '../src/map/basemap-assets.ts'

const assets = await Promise.all([...precacheGlyphs, ...spriteFiles].map(async path => {
  const info = await stat(new URL(`../public/${path}`, import.meta.url)).catch(() => null)
  return { path, size: info?.isFile() ? info.size : 0 }
}))
const missing = assets.filter(({ size }) => size === 0)
if (missing.length) {
  throw new Error(`Missing basemap assets. Run scripts/prepare-basemap.ps1 first.\n${missing.map(({ path }) => path).join('\n')}`)
}
