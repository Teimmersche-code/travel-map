import type { Region } from '../model/index.ts'
import { mapFile, mapFileName } from './regions.ts'

export type StoredRegion = { region: Region; key: string; backend: 'opfs' | 'cache' | 'blob' }

export function archiveMigration(entries: ReadonlyMap<IDBValidKey, StoredRegion>) {
  const updates = new Map<string, StoredRegion>()
  const removed: IDBValidKey[] = []
  for (const [key, item] of entries) {
    const name = mapFileName(key)
    if (!name) continue
    const file = mapFile(name)
    if (key !== file) removed.push(key)
    const current = updates.get(file) ?? entries.get(file)
    if (current && (Date.parse(current.region.builtAt) > Date.parse(item.region.builtAt) ||
        (key !== file && Date.parse(current.region.builtAt) === Date.parse(item.region.builtAt)))) continue
    if (key !== file || item.region.file !== file) updates.set(file, { ...item, region: { ...item.region, file } })
  }
  return { updates, removed }
}
