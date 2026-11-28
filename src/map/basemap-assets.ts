import { buildStyle } from './style.ts'

export const latinGlyphRanges = ['0-255', '256-511', '8192-8447']

const style = buildStyle()
const fontStacks = new Set(style.layers.flatMap(layer => {
  if (layer.type !== 'symbol' || !layer.layout?.['text-font']) return []
  const fonts = layer.layout['text-font']
  if (!Array.isArray(fonts) || !fonts.every(font => typeof font === 'string')) {
    throw new Error(`Cannot enumerate the fonts used by ${layer.id}`)
  }
  return [fonts.join(',')]
}))

export const precacheGlyphs = [...fontStacks].flatMap(font => latinGlyphRanges.map(
  range => `basemap/fonts/${font}/${range}.pbf`,
))

const sprite = style.sprite
if (typeof sprite !== 'string' || !sprite.startsWith('/basemap/')) {
  throw new Error('Expected a local basemap sprite atlas')
}
export const spriteFiles = ['.json', '.png', '@2x.json', '@2x.png'].map(ext => sprite.slice(1) + ext)
