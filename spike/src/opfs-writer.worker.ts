/// <reference lib="webworker" />

type WriteRequest = { handle: FileSystemFileHandle, blob: Blob }
const worker = self as unknown as DedicatedWorkerGlobalScope

worker.onmessage = async ({ data: { handle, blob } }: MessageEvent<WriteRequest>) => {
  try {
    const writer = await handle.createSyncAccessHandle()
    try {
      writer.truncate(0)
      let offset = 0
      const chunkSize = 1024 * 1024
      while (offset < blob.size) {
        const bytes = new Uint8Array(await blob.slice(offset, offset + chunkSize).arrayBuffer())
        let written = 0
        while (written < bytes.length) {
          const count = writer.write(bytes.subarray(written), { at: offset + written })
          if (count <= 0) throw new Error('同步寫入未完成')
          written += count
        }
        offset += written
      }
      writer.flush()
    } finally {
      writer.close()
    }
    worker.postMessage({ ok: true })
  } catch (error) {
    worker.postMessage({ ok: false, message: String(error) })
  }
}
