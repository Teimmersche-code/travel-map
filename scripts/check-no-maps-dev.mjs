import { readdir, readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'

const webFiles = new Set(['.html', '.js', '.mjs', '.css', '.json', '.map', '.webmanifest'])
for (const entry of await readdir('dist', { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue
  const file = join(entry.parentPath, entry.name)
  if (entry.name === 'maps.html' ||
      (webFiles.has(extname(file)) && (await readFile(file, 'utf8')).includes('maps/jobs'))) {
    throw new Error(`The local maps test page was included in the production build: ${file}`)
  }
}
