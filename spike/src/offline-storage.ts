export const archiveName = 'salzburg-chiemgau.pmtiles'
const storageName = 'spike-offline-map'
const cacheKey = '/__spike_local__/' + archiveName

type OpfsMethod = 'writable' | 'worker'
type Method = 'OPFS createWritable' | 'OPFS Worker (createSyncAccessHandle)' | 'Cache Storage' | 'IndexedDB Blob'
type ArchiveData = { blob: Blob, sizeBytes: number, savedAt: number }
export type StoredArchive = ArchiveData & { method: Method }

function opfsMethod(mode: OpfsMethod): Method {
  return mode === 'writable' ? 'OPFS createWritable' : 'OPFS Worker (createSyncAccessHandle)'
}

function opfsMetadata(name: string) {
  const match = /^(\d+)-(\d+)-(writable|worker)-[\da-f-]+\.pmtiles$/.exec(name)
  if (!match) return
  return { savedAt: Number(match[1]), sizeBytes: Number(match[2]), method: opfsMethod(match[3] as OpfsMethod) }
}

async function opfsDirectory(create: boolean) {
  const root = await navigator.storage.getDirectory()
  return root.getDirectoryHandle(storageName, { create })
}

async function writeWithWorker(handle: FileSystemFileHandle, blob: Blob) {
  const worker = new Worker(new URL('./opfs-writer.worker.ts', import.meta.url), { type: 'module' })
  try {
    await new Promise<void>((resolve, reject) => {
      worker.onmessage = ({ data }) => data.ok ? resolve() : reject(new Error(data.message))
      worker.onerror = event => reject(new Error(event.message || '無法執行 OPFS Worker'))
      worker.onmessageerror = () => reject(new Error('OPFS Worker 訊息無法讀取'))
      worker.postMessage({ handle, blob })
    })
  } finally {
    worker.terminate()
  }
}

async function writeOpfs(data: ArchiveData, mode: OpfsMethod): Promise<StoredArchive> {
  const directory = await opfsDirectory(true)
  if (typeof directory.entries !== 'function') throw new Error('無法列出 OPFS 檔案')
  const name = [data.savedAt, data.sizeBytes, mode, crypto.randomUUID()].join('-') + '.pmtiles'
  const handle = await directory.getFileHandle(name, { create: true })
  let blob: File
  try {
    if (mode === 'worker') {
      await writeWithWorker(handle, data.blob)
    } else {
      const writer = await handle.createWritable()
      try {
        await writer.write(data.blob)
        await writer.close()
      } catch (error) {
        await writer.abort().catch(() => {})
        throw error
      }
    }
    blob = await handle.getFile()
    assertStoredSize(blob, data.sizeBytes)
  } catch (error) {
    await directory.removeEntry(name).catch(() => {})
    throw error
  }
  // The new file is verified. Clean up only earlier files from this test.
  try {
    for await (const oldName of directory.keys()) {
      const previous = opfsMetadata(oldName)
      if (previous && previous.savedAt < data.savedAt) await directory.removeEntry(oldName).catch(() => {})
    }
  } catch {
    // Some browsers restrict enumeration. The verified file remains available.
  }
  return { ...data, blob, method: opfsMethod(mode) }
}

async function readOpfs(): Promise<StoredArchive | undefined> {
  const directory = await opfsDirectory(false)
  let latest: StoredArchive | undefined
  for await (const [name, handle] of directory.entries()) {
    const metadata = opfsMetadata(name)
    if (!metadata || handle.kind !== 'file' || latest && metadata.savedAt <= latest.savedAt) continue
    const blob = await (handle as FileSystemFileHandle).getFile()
    latest = { ...metadata, blob }
  }
  return latest
}

async function readCache(): Promise<StoredArchive | undefined> {
  const response = await caches.match(cacheKey, { cacheName: storageName })
  if (!response) return
  return {
    blob: await response.blob(),
    savedAt: Number(response.headers.get('X-Spike-Saved-At')),
    sizeBytes: Number(response.headers.get('X-Spike-Size')),
    method: 'Cache Storage'
  }
}

async function writeCache(data: ArchiveData): Promise<StoredArchive> {
  const cache = await caches.open(storageName)
  await cache.put(cacheKey, new Response(data.blob, { headers: {
    'X-Spike-Saved-At': String(data.savedAt), 'X-Spike-Size': String(data.sizeBytes)
  } }))
  return checkedCopy(await readCache(), data)
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(storageName, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('archives')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function readIndexedDb(): Promise<StoredArchive | undefined> {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('archives').objectStore('archives').get(archiveName)
      request.onsuccess = () => resolve(request.result && { ...request.result, method: 'IndexedDB Blob' })
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

async function writeIndexedDb(data: ArchiveData): Promise<StoredArchive> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('archives', 'readwrite')
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB 寫入中止'))
      transaction.objectStore('archives').put(data, archiveName)
    })
  } finally {
    db.close()
  }
  return checkedCopy(await readIndexedDb(), data)
}

export function assertStoredSize(blob: Blob, expected: number) {
  if (blob.size !== expected) throw new Error('不完整：' + blob.size + ' / ' + expected + ' bytes')
}

function checkedCopy(stored: StoredArchive | undefined, expected: ArchiveData) {
  if (!stored || stored.savedAt !== expected.savedAt || stored.sizeBytes !== expected.sizeBytes) {
    throw new Error('找不到剛存入的檔案資訊')
  }
  assertStoredSize(stored.blob, expected.sizeBytes)
  return stored
}

export async function readStoredArchive() {
  const reads = await Promise.allSettled([readOpfs(), readCache(), readIndexedDb()])
  const files = reads.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : [])
  const archive = files.sort((a, b) => b.savedAt - a.savedAt)[0]
  const errors = reads.flatMap(result => result.status === 'rejected' && result.reason?.name !== 'NotFoundError'
    ? [String(result.reason)] : [])
  return { archive, errors }
}

export async function saveArchive(blob: Blob, sizeBytes: number, record: (result: string) => void) {
  assertStoredSize(blob, sizeBytes)
  const write = async () => {
    const data = { blob, sizeBytes, savedAt: Date.now() }
    const methods = [
      { name: opfsMethod('writable'), save: () => writeOpfs(data, 'writable') },
      { name: opfsMethod('worker'), save: () => writeOpfs(data, 'worker') },
      { name: 'Cache Storage', save: () => writeCache(data) },
      { name: 'IndexedDB Blob', save: () => writeIndexedDb(data) }
    ]
    for (const method of methods) {
      try {
        return await method.save()
      } catch (error) {
        record(method.name + ' 寫入失敗：' + String(error))
      }
    }
    throw new Error('所有儲存方式都失敗，請查看各步驟紀錄')
  }
  return navigator.locks ? navigator.locks.request(storageName, write) : write()
}
