import { beginOperation } from '../app-update'
import { recordEvent } from '../firebase/diagnostics.ts'
import type { Region } from '../model/index.ts'
import { deletedFromHost, downloadDay, loadManifest, type Manifest } from './catalog.ts'
import { archiveMigration, type StoredRegion } from './archive-migration.ts'
import { downloadFailure, downloadFailureMessage, type DownloadFailure } from './download-status.ts'
import { mapsFileUrl } from './maps-site.ts'
import { mapFile, mapFileName, normalizeRegions } from './regions.ts'
import { keepScreenAwake } from './wake-lock.ts'

export type { StoredRegion } from './archive-migration.ts'
const namespace = 'travel-map-offline-v1'
const downloadLock = namespace + '/download'
const cachePrefix = '/__local_maps__/'
const changeEvent = 'travel-map:archives'
const channel = typeof window !== 'undefined' && typeof BroadcastChannel === 'function' ? new BroadcastChannel(namespace) : undefined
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
function scanArchives(store: IDBObjectStore, complete: (entries: Map<IDBValidKey, StoredRegion>) => void) {
  const entries = new Map<IDBValidKey, StoredRegion>()
  const request = store.openCursor()
  request.onsuccess = () => {
    const cursor = request.result
    if (!cursor) { complete(entries); return }
    entries.set(cursor.primaryKey, cursor.value)
    cursor.continue()
  }
  return request
}

async function readArchiveEntries() {
  const db = await database()
  return new Promise<Map<IDBValidKey, StoredRegion>>((resolve, reject) => {
    const request = scanArchives(db.transaction('regions').objectStore('regions'), resolve)
    request.onerror = () => reject(request.error)
  })
}

async function archiveRecords() {
  let entries = await readArchiveEntries()
  const { updates, removed } = archiveMigration(entries)
  if (updates.size || removed.length) {
    for (const [key, item] of updates) entries.set(key, item)
    for (const key of removed) entries.delete(key)
    await write('regions', store => {
      scanArchives(store, latest => {
        const migration = archiveMigration(latest)
        try {
          for (const [key, item] of migration.updates) { store.put(item, key); latest.set(key, item) }
          for (const key of migration.removed) { store.delete(key); latest.delete(key) }
          entries = latest
        } catch { store.transaction.abort() }
      })
    }).catch(() => {})
  }
  return [...entries.values()]
}

export const listStored = async () => (await archiveRecords()).filter(item => !!mapFileName(item.region.file))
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
const cachePath = (key: string) => cachePrefix + key
export async function readBlob(item: StoredRegion): Promise<Blob> {
  let blob
  if (item.backend === 'opfs') blob = await (await (await directory()).getFileHandle(item.key)).getFile()
  else if (item.backend === 'cache') blob = await (await (await caches.open(namespace)).match(cachePath(item.key)))?.blob()
  else blob = await read<Blob | undefined>('blobs', store => store.get(item.key))
  if (blob?.size !== item.region.sizeBytes) throw new SizeMismatch('裝置上的地圖不完整，請重新下載。')
  return blob
}

export async function installedRegions(signal?: AbortSignal) {
  const valid: Region[] = []
  for (const item of await listStored()) {
    signal?.throwIfAborted()
    if (await readBlob(item).then(() => true, () => false)) valid.push(item.region)
  }
  return valid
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

async function deleteStored(file: string) {
  const name = mapFileName(file)
  if (!name) return
  const keys = [mapFile(name), `/tiles/${name}.pmtiles`]
  const entries = await readArchiveEntries()
  const saved = keys.flatMap(key => entries.get(key) ?? [])
  if (!saved.length) return
  for (const item of saved) {
    try { await discard(item) }
    catch (error) { if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error }
  }
  await write('regions', store => {
    for (const key of keys) store.delete(key)
  })
  notify()
}

export async function deleteArchive(file: string) {
  return navigator.locks ? navigator.locks.request(downloadLock, () => deleteStored(file)) : deleteStored(file)
}

type Writer = { write(bytes: Uint8Array<ArrayBuffer>): Promise<void>; close(): Promise<void>; abort(): Promise<void> }

async function workerWriter(fileName: string, signal: AbortSignal): Promise<Writer> {
  signal.throwIfAborted()
  const worker = new Worker(new URL('./opfs-writer.worker.ts', import.meta.url), { type: 'module' })
  function terminate() {
    signal.removeEventListener('abort', terminate)
    worker.terminate()
  }
  signal.addEventListener('abort', terminate, { once: true })
  const send = (command: object, transfer: Transferable[] = []) => new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const abort = () => done(() => reject(signal.reason))
    function done(finish: () => void) {
      signal.removeEventListener('abort', abort)
      worker.onmessage = worker.onmessageerror = worker.onerror = null
      finish()
    }
    worker.onmessage = ({ data }) => done(() => data.ok ? resolve() : reject(new DOMException('無法儲存地圖。', data.name)))
    worker.onmessageerror = worker.onerror = () => done(() => reject(new Error('無法使用地圖儲存 Worker。')))
    signal.addEventListener('abort', abort, { once: true })
    try { worker.postMessage(command, transfer) } catch (error) { done(() => reject(error)) }
  })
  try {
    await send({ directoryName: namespace, fileName })
    return {
      write: bytes => send({ bytes }, [bytes.buffer]),
      async close() { try { await send({ close: true }) } finally { terminate() } },
      async abort() { terminate() },
    }
  } catch (error) { terminate(); throw error }
}

// WebKit's writable streams can overcount quota while a large file is still being written.
const methods = ['worker', 'writable', 'cache', 'blob'] as const
type Method = (typeof methods)[number]
const backendFor = (method: Method) => method === 'writable' || method === 'worker' ? 'opfs' : method

async function openWriter(method: Method, item: StoredRegion, signal: AbortSignal): Promise<Writer> {
  if (method === 'worker') return workerWriter(item.key, signal)
  if (method === 'writable') {
    const handle = await (await directory()).getFileHandle(item.key, { create: true })
    return handle.createWritable()
  }
  const chunks: ArrayBuffer[] = []
  return {
    async write(bytes) { chunks.push(bytes.buffer) },
    async close() {
      const blob = new Blob(chunks)
      chunks.length = 0
      if (method === 'cache') await (await caches.open(namespace)).put(cachePath(item.key), new Response(blob))
      else await write('blobs', store => store.put(blob, item.key))
    },
    async abort() { chunks.length = 0 },
  }
}

const fileKey = () => `download-${crypto.randomUUID()}.pmtiles`
const temporaryKey = /^download-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.pmtiles$/i

async function cleanOrphans(existing: readonly StoredRegion[]) {
  const kept = new Set(existing.map(item => item.key))
  const orphan = (key: string) => temporaryKey.test(key) && !kept.has(key)
  try {
    const root = await directory()
    for await (const key of root.keys()) if (orphan(key)) await root.removeEntry(key).catch(() => {})
  } catch { /* OPFS may be unavailable. */ }
  try {
    if (typeof caches !== 'undefined' && await caches.has(namespace)) {
      const cache = await caches.open(namespace)
      for (const request of await cache.keys()) {
        const path = new URL(request.url).pathname
        if (path.startsWith(cachePrefix) && orphan(path.slice(cachePrefix.length))) await cache.delete(request)
      }
    }
  } catch { /* Cache Storage may be unavailable. */ }
  const keys = await read<IDBValidKey[]>('blobs', store => store.getAllKeys())
  const stale = keys.filter(key => typeof key === 'string' && orphan(key))
  if (stale.length) await write('blobs', store => { for (const key of stale) store.delete(key) })
}

async function selectMethod(region: Region, signal: AbortSignal) {
  let cause: unknown
  for (const method of methods) {
    signal.throwIfAborted()
    const item: StoredRegion = { backend: backendFor(method), key: fileKey(), region: { ...region, sizeBytes: 1 } }
    let writer: Writer | undefined
    try {
      writer = await openWriter(method, item, signal)
      await writer.write(Uint8Array.of(1))
      await writer.close()
      await readBlob(item)
      signal.throwIfAborted()
      recordEvent(`離線地圖寫入方式：${method}`)
      return method
    } catch (error) {
      cause = error
      await writer?.abort().catch(() => {})
      signal.throwIfAborted()
      if (method !== 'blob') {
        const name = error instanceof Error ? error.name : 'Error'
        recordEvent(`離線地圖寫入方式 ${method} 不可用 · ${name}`)
      }
    } finally { await discard(item).catch(() => {}) }
  }
  signal.throwIfAborted()
  throw cause
}

class DownloadError extends Error {
  constructor(readonly reason: DownloadFailure, companion: boolean) { super(downloadFailureMessage(reason, companion)) }
}
class SizeMismatch extends Error {}

async function freeBytes() {
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined)
  if (estimate?.quota !== undefined && estimate.usage !== undefined) return Math.max(0, estimate.quota - estimate.usage)
}

async function quotaShortfall(error: unknown, sizeBytes: number) {
  if (!(error instanceof Error) || error.name !== 'QuotaExceededError') return
  const space = await freeBytes()
  return space !== undefined && space < sizeBytes ? sizeBytes - space : sizeBytes
}

async function receiveMap(region: Region, method: Method, signal: AbortSignal, onBytes: (bytes: number) => void, companion: boolean) {
  const space = await freeBytes()
  if (space !== undefined && space < region.sizeBytes) {
    throw new DownloadError(downloadFailure({ online: navigator.onLine, neededBytes: region.sizeBytes - space }), companion)
  }
  const item: StoredRegion = { region, backend: backendFor(method), key: fileKey() }
  let writer: Writer | undefined
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let status: number | undefined
  let fetchFailed = false
  let received = 0
  const bytesByDay = new Map<string, number>()
  try {
    signal.throwIfAborted()
    writer = await openWriter(method, item, signal)
    const file = `${mapFileName(region.file)}.pmtiles`
    const response = await fetch(mapsFileUrl(file) + '?builtAt=' + encodeURIComponent(region.builtAt), { signal, cache: 'no-store' })
      .catch(error => { fetchFailed = true; throw error })
    if (!response.ok) status = response.status
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => {})
      throw new Error('無法下載地圖。')
    }
    reader = response.body.getReader()
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      received += value.length
      const day = downloadDay()
      bytesByDay.set(day, (bytesByDay.get(day) ?? 0) + value.length)
      signal.throwIfAborted()
      if (received > region.sizeBytes) throw new SizeMismatch()
      await writer.write(value.slice())
      onBytes(received)
    }
    if (received !== region.sizeBytes) throw new SizeMismatch()
    await writer.close()
    await readBlob(item)
    signal.throwIfAborted()
    await commitArchive(item)
  } catch (error) {
    await writer?.abort().catch(() => {})
    await discard(item).catch(() => {})
    if (error instanceof SizeMismatch) throw error
    const neededBytes = await quotaShortfall(error, region.sizeBytes)
    throw new DownloadError(downloadFailure({ status, online: navigator.onLine, received, neededBytes, fetchFailed, aborted: signal.aborted }), companion)
  } finally {
    await reader?.cancel().catch(() => {})
    reader?.releaseLock()
    for (const [day, bytes] of bytesByDay) await accountBytes(day, bytes).catch(() => {})
  }
}

export type DownloadProgress = {
  completed: number; total: number; region: Region; received: number; totalReceived: number; totalBytes: number;
}

export async function downloadMaps(regions: readonly Region[], operationSignal: AbortSignal,
  progress: (value: DownloadProgress) => void, companion = false, onManifest?: (value: Manifest) => void) {
  const requested = new Map<string, Region>()
  for (const input of regions) {
    const region = normalizeRegions([input])?.[0]
    if (!region) throw new Error('離線地圖格式錯誤。')
    const previous = requested.get(region.file)
    if (!previous || Date.parse(region.builtAt) > Date.parse(previous.builtAt)) requested.set(region.file, region)
  }
  if (!requested.size) return
  const page = new AbortController()
  const onPageHide = () => page.abort()
  const signal = AbortSignal.any([operationSignal, page.signal])
  window.addEventListener('pagehide', onPageHide)
  const finish = beginOperation()
  const release = keepScreenAwake()
  try {
    if (!navigator.locks) throw new DownloadError(downloadFailure({ online: navigator.onLine, aborted: true }), companion)
    await navigator.locks.request(downloadLock, { signal }, async () => {
      const stored = await archiveRecords()
      await cleanOrphans(stored)
      const installed = new Map(stored.map(item => [item.region.file, item]))
      const pending: Region[] = []
      for (const region of requested.values()) {
        const local = installed.get(region.file)
        if (!local || Date.parse(local.region.builtAt) < Date.parse(region.builtAt) ||
            !await readBlob(local).then(() => true, () => false)) pending.push(region)
      }
      if (!pending.length) return
      const method = await selectMethod(pending[0], signal).catch(async error => {
        const neededBytes = await quotaShortfall(error, pending[0].sizeBytes)
        throw new DownloadError(downloadFailure({ online: navigator.onLine, neededBytes, aborted: true }), companion)
      })
      let totalBytes = pending.reduce((total, region) => total + region.sizeBytes, 0)
      let doneBytes = 0
      let total = pending.length
      let completed = 0
      async function refreshCatalog() {
        const manifest = await loadManifest(signal)
        if (manifest.fresh) onManifest?.(manifest)
        return manifest
      }
      const interrupted = () => new DownloadError(downloadFailure({ online: navigator.onLine, mismatch: true }), companion)
      for (const next of pending) {
        let region = next
        const report = (received: number) => progress({ completed, total, region, received,
          totalReceived: doneBytes + received, totalBytes })
        report(0)
        let removed = false
        try {
          await receiveMap(region, method, signal, report, companion).catch(async error => {
            if (!(error instanceof SizeMismatch)) throw error
            const catalog = await refreshCatalog()
            if (!catalog.fresh) throw interrupted()
            const latest = catalog.regions.find(item => item.file === region.file)
            if (!latest) { removed = true; return }
            totalBytes += latest.sizeBytes - region.sizeBytes
            region = latest
            report(0)
            await receiveMap(region, method, signal, report, companion).catch(reason => {
              if (reason instanceof SizeMismatch) throw interrupted()
              throw reason
            })
          })
        } catch (error) {
          if (!(error instanceof DownloadError) || error.reason.kind !== 'removed') throw error
          if (!deletedFromHost(region, await refreshCatalog())) throw error
          removed = true
        }
        if (removed) {
          totalBytes -= region.sizeBytes
          total--
          continue
        }
        doneBytes += region.sizeBytes
        completed++
        progress({ completed, total, region, received: region.sizeBytes,
          totalReceived: doneBytes, totalBytes })
      }
    })
  } finally {
    window.removeEventListener('pagehide', onPageHide)
    release()
    finish()
  }
}

export async function download(region: Region, signal: AbortSignal, progress: (bytes: number) => void, companion = false) {
  await downloadMaps([region], signal, value => progress(value.received), companion)
}
