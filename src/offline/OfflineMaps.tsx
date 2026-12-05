import { getDocsFromCache, query, where } from 'firebase/firestore'
import { useEffect, useRef, useState } from 'react'
import type { Region } from '../model'
import { trips, type TripEntry } from '../trips/data'
import { offlineHint, useNetworkMessage, useOnline } from '../trips/online'
import { parseManifest, hasUpdate, exceedsDailyBudget, formatMB } from './catalog'
import { changeTripRegion } from './edit-regions'
import { isRegionList, regionLimit } from './regions'
import { deleteArchive, download, listStored, todayUsage, watchArchives, type StoredRegion } from './storage'

export default function OfflineMaps({ trip, uid, close }: { trip: TripEntry; uid: string; close: () => void }) {
  const online = useOnline()
  const [remote, setRemote] = useState<Region[]>([])
  const [local, setLocal] = useState<StoredRegion[]>([])
  const [used, setUsed] = useState(0)
  const [free, setFree] = useState<number>()
  const [persisted, setPersisted] = useState<boolean>()
  const [otherTrips, setOtherTrips] = useState<TripEntry[]>([])
  const [busy, setBusy] = useState('')
  const [downloading, setDownloading] = useState(false)
  const [received, setReceived] = useState(0)
  const [error, setError] = useNetworkMessage()
  const active = useRef<AbortController | null>(null)
  const listValid = isRegionList(trip.offlineRegions)
  const selected = listValid ? trip.offlineRegions : []
  const owner = trip.ownerUid === uid && trip.status === 'active'

  async function refreshStorage() {
    const [stored, bytes, space, persist] = await Promise.all([
      listStored(), todayUsage(), navigator.storage?.estimate?.(), navigator.storage?.persisted?.(),
    ])
    setLocal(stored); setUsed(bytes); setPersisted(persist)
    setFree(space?.quota === undefined ? undefined : space.quota - (space.usage ?? 0))
  }
  useEffect(() => {
    const controller = new AbortController()
    const failed = (reason: unknown) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '無法讀取離線地圖。') }
    const refresh = () => { void refreshStorage().catch(failed) }
    refresh()
    const stop = watchArchives(refresh)
    void getDocsFromCache(query(trips, where('memberUids', 'array-contains', uid))).then(result =>
      setOtherTrips(result.docs.filter(doc => doc.id !== trip.id).map(doc => ({ ...doc.data(), id: doc.id }) as TripEntry))).catch(failed)
    // Only opening the panel starts a manifest request. Reconnect never downloads anything.
    if (navigator.onLine) void fetch('/tiles/manifest.json', { signal: controller.signal, cache: 'no-cache' })
      .then(async response => {
        if (!response.ok) throw new Error('無法讀取伺服器地圖清單。')
        setRemote(parseManifest(await response.json()))
      }).catch(failed)
    return () => { stop(); controller.abort(); active.current?.abort() }
  }, [uid, trip.id])

  async function perform(file: string, operation: () => Promise<void>, isDownload = false) {
    if (active.current) return
    active.current = new AbortController()
    setBusy(file); setDownloading(isDownload); setError(''); setReceived(0)
    try { await operation() }
    catch (reason) {
      if (!active.current?.signal.aborted) setError(reason instanceof Error ? reason.message : '離線地圖操作失敗。')
    } finally {
      active.current = null
      setBusy(''); setDownloading(false)
      await refreshStorage().catch(() => setError('無法讀取裝置儲存資訊。'))
    }
  }
  function startDownload(region: Region) {
    void perform(region.file, async () => {
      const count = await todayUsage()
      if (exceedsDailyBudget(count, region.sizeBytes) &&
        !window.confirm('今日預計下載總量超過 250 MB，建議改天下載。仍要繼續嗎？')) return
      await download(region, active.current!.signal, setReceived)
    }, true)
  }
  const available = new Map<string, Region>()
  for (const region of [...local.map(item => item.region), ...selected, ...(online ? remote : [])]) available.set(region.file, region)
  return <section className="offline-maps" aria-label="離線地圖"><header><h2>離線地圖</h2><button onClick={close}>關閉離線地圖</button></header>
    <p>今日已下載 {formatMB(used)}（本機估計，太平洋時間午夜換日）</p>
    <p>裝置剩餘空間 {free === undefined ? '無法估計' : formatMB(free)}{persisted && ' · 已設為保留'}</p>
    {!listValid && <p role="alert">行程的離線地圖清單格式錯誤。</p>}
    {error && <p role="alert">{error}</p>}
    <h3>行程清單（{selected.length}／{regionLimit}）</h3>
    {selected.length ? <ul>{selected.map(item => <li key={item.file}>{item.name}</li>)}</ul> : <p>行程尚未加入地圖。</p>}
    {owner && selected.length >= regionLimit && <p>已達 10 張上限，請先移出一張地圖。</p>}
    <h3>{online ? '可用地圖' : '裝置與行程地圖'}</h3>
    {!available.size && <p>目前沒有可顯示的地圖。</p>}
    <ul>{Array.from(available.values(), region => {
      const saved = local.find(item => item.region.file === region.file)
      const included = selected.some(item => item.file === region.file)
      const downloadable = online && remote.some(item => item.file === region.file)
      const update = saved && downloadable && hasUpdate(region, saved.region)
      const names = [trip, ...otherTrips].filter(t => isRegionList(t.offlineRegions) && t.offlineRegions.some(item => item.file === region.file))
      return <li key={region.file}><strong>{region.name}</strong> · {update ? '有新版本' : saved ? '已下載' : '未下載'}
        <p>{formatMB(region.sizeBytes)} · 打包於 {new Date(region.builtAt).toLocaleString('zh-TW')}</p>
        {saved && <p>使用行程：{names.map(t => t.name).join('、') || '無'}
          {names.length > 0 && names.every(t => t.status === 'archived') && ' · 可刪除'}</p>}
        <div className="buttons">
          {owner && <button className={!online ? 'needs-network' : ''} disabled={!!busy || !listValid || (!included && (!downloadable && online || selected.length >= regionLimit))}
            onClick={() => { if (!online) setError(offlineHint); else void perform(region.file, () => changeTripRegion(trip.id, region, !included)) }}>{included ? '移出行程' : '加入行程'}</button>}
          {downloadable && (!saved || update) && <button disabled={!!busy} onClick={() => startDownload(region)}>{saved ? '更新' : '下載'}</button>}
          {saved && <button disabled={!!busy} onClick={() => void perform(region.file, () => deleteArchive(region.file))}>刪除裝置檔案</button>}
        </div>
        {downloading && busy === region.file && <div role="status">已接收 {formatMB(received)} <progress value={received} max={region.sizeBytes} />
          <button onClick={() => active.current?.abort()}>取消下載</button></div>}
      </li>
    })}</ul>
  </section>
}
