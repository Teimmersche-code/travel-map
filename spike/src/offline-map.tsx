import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import { basemapStyle, freilassing, salzburg, useLocalArchive } from './basemap'
import { archiveName, assertStoredSize, readStoredArchive, saveArchive, type StoredArchive } from './offline-storage'

type Update = (result: string) => void
type Progress = { received: number, total: number, source: string }

async function downloadArchive(signal: AbortSignal, update: (progress: Progress) => void, record: Update) {
  const storage = navigator.storage
  const persistence = storage?.persist?.().catch(() => undefined)
  const estimate = await storage?.estimate?.().catch(() => undefined)
  const persisted = await persistence
  record('下載前儲存估算：使用 ' + (estimate?.usage ?? '未知') + ' / 配額 ' +
    (estimate?.quota ?? '未知') + ' bytes，persist() ' + (persisted ?? '無法確認'))

  const options = { signal, cache: 'no-store', redirect: 'error' } as const
  const manifest = await fetch('/tiles/manifest.json', options)
  if (!manifest.ok) throw new Error('無法讀取地圖清單（HTTP ' + manifest.status + '）')
  const entries: { file?: string, sizeBytes?: number }[] = await manifest.json()
  const expected = Array.isArray(entries) ? entries.find(entry => entry?.file === archiveName)?.sizeBytes : undefined
  if (typeof expected !== 'number' || !Number.isSafeInteger(expected) || expected < 127) {
    throw new Error('清單缺少有效的測試檔大小')
  }
  if (estimate?.quota !== undefined && estimate.usage !== undefined && estimate.quota - estimate.usage < expected) {
    throw new Error('估計可用的裝置儲存空間不足，需 ' + expected + ' bytes')
  }

  const response = await fetch('/tiles/' + archiveName, options)
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel()
    throw new Error('整檔下載失敗（HTTP ' + response.status + '）')
  }
  const encoding = response.headers.get('Content-Encoding')
  const length = response.headers.get('Content-Length')
  // Fetch streams decoded bytes. An encoded length is not a progress denominator.
  const headerSize = (!encoding || encoding.toLowerCase() === 'identity') && Number(length) === expected
  const source = headerSize ? 'Content-Length' : 'manifest.json 的 sizeBytes'
  const total = headerSize ? Number(length) : expected
  record('下載整檔 ' + archiveName + '，進度依據 ' + source + '（' + total + ' bytes），Content-Encoding ' + (encoding ?? '無'))
  update({ received: 0, total, source })

  const reader = response.body.getReader()
  const chunks: BlobPart[] = []
  let received = 0
  let ended = false
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        ended = true
        break
      }
      received += value.byteLength
      update({ received, total, source })
      if (received > expected) throw new Error('不完整：下載資料超出清單大小（' + received + ' / ' + expected + ' bytes）')
      chunks.push(value)
    }
  } catch (error) {
    if (received < expected && !signal.aborted) {
      throw new Error('不完整：' + received + ' / ' + expected + ' bytes，下載中斷', { cause: error })
    }
    throw error
  } finally {
    if (!ended) await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  const blob = new Blob(chunks)
  assertStoredSize(blob, expected)
  return { blob, expected }
}

function isComplete(stored: StoredArchive) {
  return Number.isSafeInteger(stored.sizeBytes) && stored.sizeBytes >= 127 && stored.blob.size === stored.sizeBytes
}

function describe(stored: StoredArchive) {
  return (isComplete(stored) ? '完整' : '不完整') + '，' + stored.blob.size +
    ' / ' + stored.sizeBytes + ' bytes，' + stored.method + '，存入時間 ' + new Date(stored.savedAt).toISOString()
}

function sameStoredFile(previous: StoredArchive, current: StoredArchive) {
  return previous.savedAt === current.savedAt && previous.method === current.method &&
    previous.sizeBytes === current.sizeBytes && previous.blob.size === current.blob.size &&
    (!(previous.blob instanceof File && current.blob instanceof File) ||
      previous.blob.lastModified === current.blob.lastModified)
}

export function OfflineMap({ record }: { record: Update }) {
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const mounted = useRef(false)
  const download = useRef<AbortController | null>(null)
  const checking = useRef(false)
  const [stored, setStored] = useState<StoredArchive>()
  const [activity, setActivity] = useState('開頁檢查既有檔案')
  const [busy, setBusy] = useState(true)
  const [online, setOnline] = useState(navigator.onLine)
  const [shellReady, setShellReady] = useState(Boolean(navigator.serviceWorker?.controller))
  const [progress, setProgress] = useState<Progress>()
  const [error, setError] = useState('')
  const [mapError, setMapError] = useState('')
  const file = useMemo(() => stored && isComplete(stored)
    ? new File([stored.blob], archiveName, { lastModified: stored.savedAt }) : undefined, [stored])
  const reportMapError = useCallback((message: string) => {
    setMapError(message)
    record('離線底圖：' + message)
  }, [record])
  const archive = useLocalArchive(file, record, reportMapError)

  const inspect = useCallback(async (label: string) => {
    if (checking.current || download.current) return
    checking.current = true
    setBusy(true)
    setError('')
    setMapError('')
    setProgress(undefined)
    setActivity(label)
    try {
      const { archive, errors } = await readStoredArchive()
      if (!mounted.current) return
      for (const failure of errors) record('檢查本機儲存：' + failure)
      setStored(previous => previous && archive && sameStoredFile(previous, archive) ? previous : archive)
      const message = archive ? describe(archive) : '沒有已存檔案'
      setActivity(label + '：' + message)
      record(label + '：' + message)
    } catch (error) {
      if (mounted.current) {
        setError(String(error))
        record(label + '失敗：' + String(error))
      }
    } finally {
      checking.current = false
      if (mounted.current) setBusy(false)
    }
  }, [record])

  useEffect(() => {
    mounted.current = true
    const connectivity = () => setOnline(navigator.onLine)
    const controller = () => setShellReady(Boolean(navigator.serviceWorker?.controller))
    window.addEventListener('online', connectivity)
    window.addEventListener('offline', connectivity)
    navigator.serviceWorker?.addEventListener('controllerchange', controller)
    void inspect('開頁讀取既有檔案')
    return () => {
      mounted.current = false
      download.current?.abort()
      window.removeEventListener('online', connectivity)
      window.removeEventListener('offline', connectivity)
      navigator.serviceWorker?.removeEventListener('controllerchange', controller)
    }
  }, [inspect])

  useEffect(() => {
    if (!archive || !container.current) return
    let instance: maplibregl.Map
    try {
      instance = new maplibregl.Map({
        container: container.current, style: basemapStyle(archive), center: salzburg, zoom: 13,
        attributionControl: false
      })
    } catch (error) {
      reportMapError(String(error))
      return
    }
    map.current = instance
    instance.addControl(new maplibregl.NavigationControl({ showCompass: false }))
    instance.on('load', () => {
      const roads = instance.queryRenderedFeatures().filter(feature => feature.sourceLayer === 'transportation').length
      record('離線底圖已載入，縮放 ' + instance.getZoom().toFixed(1) + '，畫面內交通圖徵 ' + roads)
    })
    instance.on('zoomend', () => record('離線底圖縮放至 ' + instance.getZoom().toFixed(1)))
    instance.on('error', event => reportMapError(event.error.message))
    return () => {
      map.current = null
      instance.remove()
    }
  }, [archive, record, reportMapError])

  async function retrieve(label: '首次下載' | '重新下載') {
    if (checking.current || download.current || !navigator.onLine) return
    const controller = new AbortController()
    download.current = controller
    setBusy(true)
    setError('')
    setMapError('')
    setProgress(undefined)
    setActivity(label + '：檢查儲存與清單')
    try {
      const { blob, expected } = await downloadArchive(controller.signal, update => {
        if (!mounted.current) return
        setActivity(label + '：下載中')
        setProgress(update)
      }, result => { if (mounted.current) record(result) })
      controller.signal.throwIfAborted()
      setActivity(label + '：存入裝置並驗證大小')
      const archive = await saveArchive(blob, expected, result => { if (mounted.current) record(result) })
      if (!mounted.current) return
      setStored(archive)
      setActivity(label + '：' + describe(archive))
      record(label + '：' + describe(archive))
    } catch (reason) {
      if (mounted.current) {
        setActivity(label + '失敗')
        setError(String(reason))
        record(label + '失敗：' + String(reason))
      }
    } finally {
      download.current = null
      if (mounted.current) setBusy(false)
    }
  }

  return <section>
    <p>測試檔約 42 MB。開頁只檢查裝置上的檔案。下載前請連上 Wi-Fi。</p>
    <p>{shellReady ? '離線頁面已快取' : '離線頁面尚未快取完成'}</p>
    <div>
      <button disabled={busy} onClick={() => void inspect('手動檢查已存檔案')}>檢查已存檔案</button>
      {stored
        ? <button disabled={busy || !online} onClick={() => void retrieve('重新下載')}>重新下載（約 42 MB）</button>
        : <button disabled={busy || !online} onClick={() => void retrieve('首次下載')}>首次下載（約 42 MB）</button>}
    </div>
    <p role="status">{activity}</p>
    {progress && <div>
      <progress aria-label="地圖下載進度" value={Math.min(progress.received, progress.total)} max={progress.total}/>
      <span> {progress.received.toLocaleString()} / {progress.total.toLocaleString()} bytes（{progress.source}）</span>
    </div>}
    {stored && <dl>
      <div><dt>檔案完整性</dt><dd>{isComplete(stored) ? '完整' : '不完整'}</dd></div>
      <div><dt>實際／清單大小</dt><dd>{stored.blob.size.toLocaleString()} / {stored.sizeBytes.toLocaleString()} bytes</dd></div>
      <div><dt>儲存方式</dt><dd>{stored.method}</dd></div>
      <div><dt>存入時間</dt><dd>{new Date(stored.savedAt).toLocaleString('zh-TW')}</dd></div>
    </dl>}
    {error && <p role="alert">{error}</p>}
    {mapError && <p role="alert">{mapError}</p>}
    <div hidden={!archive}>
      <button onClick={() => map.current?.jumpTo({ center: salzburg, zoom: 14 })}>薩爾斯堡</button>
      <button onClick={() => map.current?.jumpTo({ center: freilassing, zoom: 14 })}>Freilassing（德國側）</button>
      <div ref={container} className="map" aria-label="離線底圖"/>
    </div>
  </section>
}
