/// <reference lib="webworker" />

type Command = { directoryName: string; fileName: string } | { bytes: Uint8Array } | { close: true }
const worker = self as unknown as DedicatedWorkerGlobalScope
let writer: FileSystemSyncAccessHandle | undefined
let offset = 0

worker.onmessage = async ({ data }: MessageEvent<Command>) => {
  try {
    if ('directoryName' in data) {
      const root = await navigator.storage.getDirectory()
      const directory = await root.getDirectoryHandle(data.directoryName, { create: true })
      const file = await directory.getFileHandle(data.fileName, { create: true })
      writer = await file.createSyncAccessHandle()
      writer.truncate(0)
    } else if (writer && 'bytes' in data) {
      let written = 0
      while (written < data.bytes.length) {
        const count = writer.write(data.bytes.subarray(written), { at: offset })
        if (count <= 0) throw new Error('同步寫入未完成')
        written += count
        offset += count
      }
    } else if (writer && 'close' in data) {
      try { writer.flush() } finally { writer.close(); writer = undefined }
    } else throw new Error('地圖儲存未開啟')
    worker.postMessage({ ok: true })
  } catch (error) {
    try { writer?.close() } catch { /* The original write error takes precedence. */ }
    writer = undefined
    worker.postMessage({ ok: false, name: error instanceof Error ? error.name : 'Error' })
  }
}
