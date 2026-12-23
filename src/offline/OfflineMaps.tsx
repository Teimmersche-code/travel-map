import { getDocsFromCache, query, where } from 'firebase/firestore'
import { useEffect, useRef, useState } from 'react'
import type { Region } from '../model'
import { readTrip, trips, type TripEntry } from '../trips/data'
import { offlineHint, useNetworkMessage, useOnline } from '../trips/online'
import { ServerWait, useAction } from '../trips/ui'
import { loadManifest, hasUpdate, exceedsDailyBudget, formatMB } from './catalog'
import { changeTripRegion } from './edit-regions'
import { isRegionList, regionLabel, regionLimit } from './regions'
import { deleteArchive, download, listStored, todayUsage, watchArchives, type StoredRegion } from './storage'
import { ActionButton, FinePrint, GroupCard, Icon, MoreMenu, TopBar, WarningLine } from '../ui/controls'
import { isDatabaseClosingError } from '../navigation'
import { formatDate } from '../ui/date-label'

export default function OfflineMaps({ trip, uid, close, onMap, restoreError }: {
  trip: TripEntry; uid: string; close: () => void; onMap?: boolean; restoreError?: string;
}) {
  const online = useOnline()
  const [remote, setRemote] = useState<Region[]>([])
  const [local, setLocal] = useState<StoredRegion[]>([])
  const [used, setUsed] = useState(0)
  const [free, setFree] = useState<number>()
  const [persisted, setPersisted] = useState<boolean>()
  const [otherTrips, setOtherTrips] = useState<TripEntry[]>([])
  const [localOperation, setLocalOperation] = useState('')
  const regionEdit = useAction()
  const busy = !!localOperation || regionEdit.busy
  const [downloading, setDownloading] = useState(false)
  const [received, setReceived] = useState(0)
  const [error, setError] = useNetworkMessage()
  const active = useRef<AbortController | null>(null)
  const listValid = isRegionList(trip.offlineRegions)
  const selected = listValid ? trip.offlineRegions : []
  const owner = trip.ownerUid === uid
  const canEdit = owner && trip.status === 'active'

  async function refreshStorage() {
    const [stored, bytes, space, persist] = await Promise.all([
      listStored(), todayUsage(), navigator.storage?.estimate?.(), navigator.storage?.persisted?.(),
    ])
    setLocal(stored); setUsed(bytes); setPersisted(persist)
    setFree(space?.quota === undefined ? undefined : space.quota - (space.usage ?? 0))
  }
  useEffect(() => {
    const controller = new AbortController()
    const failed = (reason: unknown) => {
      if (!controller.signal.aborted && !isDatabaseClosingError(reason)) {
        setError(reason instanceof Error ? reason.message : '無法讀取離線地圖。')
      }
    }
    const refresh = () => { void refreshStorage().catch(failed) }
    refresh()
    const stop = watchArchives(refresh)
    void getDocsFromCache(query(trips, where('memberUids', 'array-contains', uid))).then(result =>
      setOtherTrips(result.docs.filter(doc => doc.id !== trip.id).map(doc => readTrip(doc.id, doc.data())))).catch(failed)
    // Only opening the panel starts a manifest request. Reconnect never downloads anything.
    if (navigator.onLine) void loadManifest(controller.signal)
      .then(manifest => {
        if (!manifest.fresh && manifest.fetchedAt === null) throw new Error('無法讀取伺服器地圖清單。')
        setRemote(manifest.regions)
      }).catch(failed)
    return () => { stop(); controller.abort(); active.current?.abort() }
  }, [uid, trip.id])

  async function perform(file: string, operation: () => Promise<void>, isDownload = false) {
    if (active.current || regionEdit.busy) return
    active.current = new AbortController()
    setLocalOperation(file); setDownloading(isDownload); setError(''); setReceived(0)
    regionEdit.setError('')
    try { await operation() }
    catch (reason) {
      if (!active.current?.signal.aborted && !isDatabaseClosingError(reason)) {
        setError(reason instanceof Error ? reason.message : '離線地圖操作失敗。')
      }
    } finally {
      active.current = null
      setLocalOperation(''); setDownloading(false)
      await refreshStorage().catch(() => setError('無法讀取裝置儲存資訊。'))
    }
  }
  function startDownload(region: Region) {
    void perform(region.file, async () => {
      const count = await todayUsage()
      if (exceedsDailyBudget(count, region.sizeBytes) &&
        !window.confirm('今日預計下載總量超過 250 MB，建議改天下載。仍要繼續嗎？')) return
      await download(region, active.current!.signal, setReceived, !owner)
    }, true)
  }
  const available = new Map<string, Region>()
  for (const region of [...local.map(item => item.region), ...selected, ...(online ? remote : [])]) available.set(region.file, region)
  const mapsForTrip = selected.map(region => available.get(region.file) ?? region)
  const otherMaps = [...available.values()].filter(region => !selected.some(item => item.file === region.file))
  function row(region: Region, included: boolean) {
      const label = regionLabel(selected.find(item => item.file === region.file) ?? region,
        remote.find(item => item.file === region.file))
      const saved = local.find(item => item.region.file === region.file)
      const downloadable = online && remote.some(item => item.file === region.file)
      const update = saved && downloadable && hasUpdate(region, saved.region)
      const names = [trip, ...otherTrips].filter(t => isRegionList(t.offlineRegions) && t.offlineRegions.some(item => item.file === region.file))
      const archivedOnly = !!saved && names.length > 0 && names.every(t => t.status === 'archived')
      const remove = () => void perform(region.file, () => deleteArchive(region.file))
      const include = () => {
        if (busy) return
        if (!online) { setError(offlineHint); return }
        setError('')
        void regionEdit.run(() => changeTripRegion(trip.id, region, !included),
          reason => reason instanceof Error ? reason.message : '離線地圖操作失敗。', region.file)
      }
      return <li key={region.file}><div className="inline-item"><div><strong>{label}</strong>
        <small className="map-file-state">{[formatMB(region.sizeBytes), formatDate(new Date(region.builtAt), true),
          update ? '有新版本' : saved ? '已下載' : '未下載'].join(' · ')}</small>
        {saved && <small className="map-file-state">使用行程 {names.map(t => t.name).join('、') || '無'}</small>}</div>
        <div className="map-file-actions">
          {included && (!saved || update) && (downloadable || !online) && <ActionButton variant="small" disabled={busy || !online}
            onClick={() => startDownload(region)}>{saved ? '更新' : '下載'}{!online && <small>需要網路</small>}</ActionButton>}
          {!included && canEdit && <ActionButton variant="small" disabled={busy || !online || !listValid || !downloadable || selected.length >= regionLimit}
            onClick={include}>＋ 加入{!online && <small>需要網路</small>}</ActionButton>}
          {!included && archivedOnly && <ActionButton variant="small" className="danger" disabled={busy} onClick={remove}>刪除</ActionButton>}
          {(included && canEdit || saved && (included || !archivedOnly)) && <MoreMenu inline label={`${label}操作`}>
            {included && canEdit && <button disabled={busy || !online} onClick={include}>移出行程{!online && <small>需要網路</small>}</button>}
            {saved && <button className="danger" disabled={busy} onClick={remove}>刪除手機上的檔案</button>}
          </MoreMenu>}
        </div></div>
        <ServerWait action={regionEdit} target={region.file} />
        {downloading && localOperation === region.file && <div role="status">已接收 {formatMB(received)} <progress value={received} max={region.sizeBytes} />
          <button onClick={() => active.current?.abort()}>取消</button></div>}
      </li>
  }
  return <section className="offline-maps" aria-label="離線地圖">
    <TopBar className="page-topbar" title={<h2>離線地圖</h2>}
      leading={<ActionButton variant="icon" aria-label="關閉離線地圖" onClick={close}><Icon name="back" /></ActionButton>} />
    {restoreError && <WarningLine>{restoreError}</WarningLine>}
    {!listValid && <WarningLine>行程的離線地圖清單格式錯誤。</WarningLine>}
    {error && <WarningLine>{error}</WarningLine>}
    {regionEdit.error && <WarningLine>{regionEdit.error}</WarningLine>}
    <GroupCard title={`這個行程 ${selected.length}/${regionLimit}`}>
      {mapsForTrip.length ? <ul className="map-files plain-list">{mapsForTrip.map(region => row(region, true))}</ul> : <p>行程尚未加入地圖。</p>}
      {canEdit && selected.length >= regionLimit && <small>已達 10 張上限，請先移出一張地圖。</small>}
    </GroupCard>
    {owner && <GroupCard title="其他地圖">{otherMaps.length ? <ul className="map-files plain-list">{otherMaps.map(region => row(region, false))}</ul> : <p>目前沒有其他地圖。</p>}</GroupCard>}
    <FinePrint>剩餘空間 {free === undefined ? '無法估計' : formatMB(free)}{persisted && ' · 已設為保留'}<br />
      今日已下載 {formatMB(used)}（本機估計，太平洋時間午夜換日）
      {!onMap && <><br /><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></>}</FinePrint>
  </section>
}
