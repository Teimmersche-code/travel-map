import { copyFile, mkdir, readFile, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const source = fileURLToPath(new URL('../../dist-tiles/', import.meta.url))
const target = fileURLToPath(new URL('../dist/tiles/', import.meta.url))
const manifest = path.join(source, 'manifest.json')
const regions = JSON.parse(await readFile(manifest, 'utf8'))
if (!Array.isArray(regions) || !regions.length) throw new Error('Build a region first.')
await mkdir(target, { recursive: true })
for (const region of regions) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*\.pmtiles$/.test(region.file)) {
    throw new Error('Invalid region filename.')
  }
  const archive = path.join(source, region.file)
  if ((await stat(archive)).size !== region.sizeBytes) throw new Error('Archive size mismatch: ' + region.file)
  await copyFile(archive, path.join(target, region.file))
}
await copyFile(manifest, path.join(target, 'manifest.json'))
