import type { Region } from '../model'
import { downloadDay } from './catalog'

type Backend = 'opfs' | 'cache' | 'blob'
export type StoredRegion = { region: Region; key: string; backend: Backend }
const namespace = 'travel-map-offline-v1'
const changeEvent = 'travel-map:archives'
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(namespace) : undefined
channel?.addEventListener('message', () => window.dispatchEvent(new Event(changeEvent)))
let opening: Promise<IDBDatabase> | undefined

function database() {
  if (!opening) opening = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(namespace, 1)
    req.onupgradeneeded = () => {
      for (const name of ['regions', 'blobs', 'usage']) req.result.createObjectStore(name)
    }
    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => { db.close(); opening = undefined }
      resolve(db)
    }
    req.onerror = () => { opening = undefined; reject(req.error) }
  })
  return opening
}
async function read<T>(name: string, query: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database()
  return new Promise<T>((resolve, reject) => {
    const request = query(db.transaction(name).objectStore(name))
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
async function write(name: string, update: (store: IDBObjectStore) => void) {
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(name, 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('裝置儲存中止。'))
    update(tx.objectStore(name))
  })
}
export const listStored = () => read<StoredRegion[]>('regions', store => store.getAll())
export const todayUsage = async () => (await read<number | undefined>('usage', store => store.get(downloadDay()))) ?? 0
async function accountBytes(day: string, bytes: number) {
  await write('usage', store => {
    const request = store.get(day)
    request.onsuccess = () => store.put((request.result ?? 0) + bytes, day)
  })
}
export function watchArchives(listener: () => void) {
  window.addEventListener(changeEvent, listener)
  return () => window.removeEventListener(changeEvent, listener)
}
function notify() {
  window.dispatchEvent(new Event(changeEvent))
  channel?.postMessage(true)
}
async function directory() {
  return (await navigator.storage.getDirectory()).getDirectoryHandle(namespace, { create: true })
}
const cachePath = (key: string) => '/__local_maps__/' + key
export async function readBlob(item: StoredRegion): Promise<Blob> {
  let blob
  if (item.backend === 'opfs') blob = await (await (await directory()).getFileHandle(item.key)).getFile()
  else if (item.backend === 'cache') blob = await (await (await caches.open(namespace)).match(cachePath(item.key)))?.blob()
  else blob = await read<Blob | undefined>('blobs', store => store.get(item.key))
  if (blob?.size !== item.region.sizeBytes) throw new Error('裝置上的地圖不完整，請重新下載。')
  return blob
}
async function discard(item: StoredRegion) {
  if (item.backend === 'opfs') await (await directory()).removeEntry(item.key)
  else if (item.backend === 'cache') await (await caches.open(namespace)).delete(cachePath(item.key))
  else await write('blobs', store => store.delete(item.key))
}
async function commitArchive(next: StoredRegion) {
  let obsolete: StoredRegion | undefined
  await write('regions', store => {
    const req = store.get(next.region.file)
    req.onsuccess = () => {
      const previous = req.result as StoredRegion | undefined
      if (previous && Date.parse(previous.region.builtAt) > Date.parse(next.region.builtAt)) {
        obsolete = next
      } else {
        store.put(next, next.region.file)
        obsolete = previous
      }
    }
  })
  notify()
  if (obsolete) await discard(obsolete).catch(() => {})
}

export async function deleteArchive(file: string) {
  const saved = await read<StoredRegion | undefined>('regions', store => store.get(file))
  if (!saved) return
  try { await discard(saved) }
  catch (error) { if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error }
  await write('regions', store => {
    const req = store.get(file)
    req.onsuccess = () => { if (req.result?.key === saved.key) store.delete(file) }
  })
  notify()
}

async function workerWrite(handle: FileSystemFileHandle, blob: Blob) {
  const worker = new Worker(new URL('./opfs-writer.worker.ts', import.meta.url), { type: 'module' })
  try {
    await new Promise<void>((resolve, reject) => {
      worker.onmessage = ({ data }) => data.ok ? resolve() : reject(new Error(data.message))
      worker.onmessageerror = worker.onerror = () => reject(new Error('無法使用地圖儲存 Worker。'))
      worker.postMessage({ handle, blob })
    })
  } finally { worker.terminate() }
}
async function save(region: Region, blob: Blob, signal: AbortSignal) {
  for (const method of ['writable', 'worker', 'cache', 'blob'] as const) {
    signal.throwIfAborted()
    const backend = method === 'writable' || method === 'worker' ? 'opfs' : method
    const item: StoredRegion = { backend, region, key: crypto.randomUUID() + '.pmtiles' }
    try {
      if (method === 'writable' || method === 'worker') {
        const file = await (await directory()).getFileHandle(item.key, { create: true })
        if (method === 'worker') await workerWrite(file, blob)
        else {
          const writer = await file.createWritable()
          try { await writer.write(blob); await writer.close() }
          catch (error) { await writer.abort().catch(() => {}); throw error }
        }
      } else if (method === 'cache') await (await caches.open(namespace)).put(cachePath(item.key), new Response(blob))
      else await write('blobs', store => store.put(blob, item.key))
      await readBlob(item)
      signal.throwIfAborted()
      await commitArchive(item)
      return
    } catch (error) {
      await discard(item).catch(() => {})
      signal.throwIfAborted()
      if (method === 'blob') throw error
    }
  }
}
export async function download(region: Region, signal: AbortSignal, progress: (bytes: number) => void) {
  const usage = await navigator.storage?.estimate?.()
  if (usage?.quota !== undefined && usage.usage !== undefined && usage.quota - usage.usage < region.sizeBytes) {
    throw new Error('裝置剩餘空間不足，請先釋放空間。')
  }
  const response = await fetch(region.file + '?builtAt=' + encodeURIComponent(region.builtAt), { signal, cache: 'no-store' })
  if (!response.ok || !response.body) throw new Error('無法下載地圖。')
  const reader = response.body.getReader()
  const chunks: ArrayBuffer[] = []
  const bytesByDay = new Map<string, number>()
  let total = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      total += value.length
      const day = downloadDay()
      bytesByDay.set(day, (bytesByDay.get(day) ?? 0) + value.length)
      if (total > region.sizeBytes) throw new Error('地圖檔案大小與清單不符。')
      chunks.push(value.slice().buffer)
      progress(total)
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
    for (const [day, bytes] of bytesByDay) await accountBytes(day, bytes)
  }
  if (total !== region.sizeBytes) throw new Error('地圖下載不完整，請再試一次。')
  await save(region, new Blob(chunks), signal)
}
