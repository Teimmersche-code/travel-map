import { readFile, stat } from 'node:fs/promises'

const style = JSON.parse(await readFile(new URL('../src/positron.json', import.meta.url), 'utf8'))
if (style.layers.some(layer => layer.source && layer.source !== 'openmaptiles')) {
  throw new Error('The offline comparison requires another data source.')
}
const fonts = new Set(style.layers.flatMap(layer => layer.layout?.['text-font'] ?? []))
const resources = [
  ...[...fonts].map(name => 'fonts/' + name + '/0-255.pbf'),
  ...['.json', '.png', '@2x.json', '@2x.png'].map(ext => 'sprites/ofm' + ext)
]
for (const resource of resources) {
  const file = new URL('../public/basemap/' + resource, import.meta.url)
  if (!(await stat(file).catch(() => null))?.size) {
    throw new Error('Missing ' + resource + '. Run scripts/prepare-basemap.ps1 first.')
  }
}
