import type { User } from 'firebase/auth'
import { query, where } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { cacheClearResult } from './firebase/cache-clear-result'
import { clearTripCache, pendingCacheChanges, waitForCacheWrites } from './firebase/clear-cache'
import { estimateUsage } from './firebase/usage'
import { firestoreStorageLimit } from './firebase/usage-estimate'
import { formatMB } from './offline/catalog'
import { listStored, watchArchives } from './offline/storage'
import { canCreate, trips } from './trips/data'
import { offlineHint, useOnline } from './trips/online'
import { serverDocuments } from './trips/server-data'
import { useAction } from './trips/ui'
import { isDatabaseClosingError } from './navigation'
import { ActionButton, CardAction, FinePrint, GroupCard, WarningLine } from './ui/controls'

async function appCacheBytes() {
  let bytes = 0
  for (const key of await caches.keys()) {
    if (!key.startsWith('workbox-precache-') && key !== 'basemap-glyphs-v1') continue
    const cache = await caches.open(key)
    for (const request of await cache.keys()) {
      const response = await cache.match(request)
      if (response) bytes += (await response.blob()).size
    }
  }
  return bytes
}

const approximate = (bytes?: number) => bytes === undefined ? '無法估計' : '約 ' + formatMB(bytes)

export default function AccountStorage({ user, openMaps }: { user: User; openMaps: () => void }) {
  const online = useOnline()
  const action = useAction()
  const [used, setUsed] = useState<number>()
  const [maps, setMaps] = useState<number>()
  const [app, setApp] = useState<number>()
  const [pending, setPending] = useState<number>()
  const [usage, setUsage] = useState<Awaited<ReturnType<typeof estimateUsage>>>()
  const [calculating, setCalculating] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [usageError, setUsageError] = useState('')
  const { uid } = user
  useEffect(() => {
    let current = true
    const refresh = () => {
      void navigator.storage?.estimate?.().then(result => {
        if (current) setUsed(Number.isFinite(result.usage) && result.usage! >= 0 ? result.usage : undefined)
      }).catch(() => { if (current) setUsed(undefined) })
      void listStored().then(items => {
        if (current) setMaps(items.reduce((bytes, item) => bytes + item.region.sizeBytes, 0))
      }).catch(() => { if (current) setMaps(undefined) })
      void appCacheBytes().then(bytes => { if (current) setApp(bytes) }).catch(() => { if (current) setApp(undefined) })
    }
    refresh()
    const stop = watchArchives(refresh)
    return () => { current = false; stop() }
  }, [])
  useEffect(() => {
    let current = true
    const waiting = waitForCacheWrites()
    const receive = (count: number) => { if (current) setPending(count) }
    void pendingCacheChanges(waiting, uid).then(receive).catch(() => {})
    void waiting.then(() => receive(0)).catch(() => {})
    return () => { current = false }
  }, [uid, online])

  async function checkQueue() {
    const waiting = waitForCacheWrites()
    const count = await pendingCacheChanges(waiting, uid)
    setPending(count)
    if (count > 0) void waiting.then(() => setPending(0)).catch(() => {})
    return count === 0
  }

  function clear() {
    if (!online || !navigator.onLine) { action.setError(offlineHint); return }
    void action.run(async () => {
      if (!await checkQueue()) return
      if (!window.confirm('清除後，所有行程在沒有網路時都將無法查看，直到重新執行「準備離線」。雲端資料不受影響；離線地圖不會被清除。')) return
      const membership = query(trips, where('memberUids', 'array-contains', uid))
      const rows = await serverDocuments(membership, trips.path)
      const today = new Intl.DateTimeFormat('sv-SE').format(new Date())
      const traveling = rows.docs.some(trip => {
        const start = trip.get('startDate')
        const end = trip.get('endDate') ?? start
        return trip.get('status') === 'active' && start && start <= today && today <= end
      })
      if (traveling && !window.confirm('目前在旅途中，建議改為只刪除特定的離線地圖。仍要清除嗎？')) return
      if (!navigator.onLine) { action.setError(offlineHint); return }
      if (!await checkQueue()) return
      setClearing(true)
      try { await clearTripCache() } finally { setClearing(false) }
    }, '無法清除行程副本，請確認連線後再試一次。')
  }

  function calculate() {
    if (!online || !navigator.onLine) { action.setError(offlineHint); return }
    void action.run(async () => {
      setUsageError('')
      setCalculating(true)
      try { setUsage(await estimateUsage(uid)) }
      catch (error) {
        if (!isDatabaseClosingError(error)) setUsageError('無法計算 Firestore 用量，請確認連線後再試一次。')
      }
      finally { setCalculating(false) }
    }, '無法計算 Firestore 用量，請確認連線後再試一次。')
  }

  const networkProps = { className: online ? '' : 'needs-network', 'aria-disabled': !online }
  const remaining = used !== undefined && maps !== undefined && app !== undefined ? used - maps - app : -1
  const tripBytes = remaining >= 0 ? remaining : undefined
  const percent = usage && usage.bytes * 100 / firestoreStorageLimit
  return <>
    <GroupCard title={<span className="storage-pair">手機上的資料<span>{used === undefined ? '無法估計' : '共' + approximate(used)}</span></span>}>
      <dl className="storage-breakdown"><div className="storage-usage-row">
        <dt>行程副本<small>打開過的行程與照片，含已封存</small></dt><dd>{approximate(tripBytes)}</dd>
      </div></dl>
      <ActionButton className="storage-maps-row" onClick={openMaps} aria-label="離線地圖">
        <span>離線地圖</span><span>{approximate(maps)} <span aria-hidden="true">›</span></span>
      </ActionButton>
      <dl className="storage-breakdown"><div className="storage-usage-row">
        <dt>App 本體<small>程式與字型，無法在此清除</small></dt><dd>{approximate(app)}</dd>
      </div></dl>
      <CardAction {...networkProps} destructive aria-disabled={!online || pending !== 0} disabled={action.busy || online && pending !== 0} onClick={clear}>
        清除行程副本{tripBytes !== undefined && `（${approximate(tripBytes)}）`}{!online && <small>需要網路</small>}
      </CardAction>
      {pending === undefined && <p role="status">正在確認未同步的變更…</p>}
      {!!pending && <p role="status">還有 {pending} 筆變更未同步，請連網同步後再清除</p>}
      {clearing && <p role="status">正在清除行程副本…</p>}
      {cacheClearResult === 'cleared' && <p role="status">已清除。請對即將使用的行程重新執行「準備離線」。</p>}
      {cacheClearResult === 'failed' && <WarningLine>請關閉其他 GuideMap 頁面後重試清除。</WarningLine>}
      {action.error && <WarningLine>{action.error}</WarningLine>}
    </GroupCard>
    <FinePrint>清除後雲端資料不變。有網路時打開行程會自動重新下載；沒網路時要先重新「準備離線」才看得到。</FinePrint>
    {canCreate(user) && <GroupCard title="雲端用量" rows>
      {usage ? <details className="cloud-usage"><summary>約 {formatMB(usage.bytes)}／1 GiB（{percent!
        .toLocaleString('zh-TW', { maximumFractionDigits: 0 })}%）<small>照片 {usage.photos} 張</small></summary>
        <ul>{usage.trips.map(trip => <li key={trip.id}>{trip.name} · 約 {formatMB(trip.bytes)} · 照片 {trip.photos} 張</li>)}</ul>
      </details> : <p>尚未計算</p>}
      {percent !== undefined && percent >= 80 && <p className="cloud-warning">雲端空間已用 80% 以上。可將已結束的行程封存，再「釋放照片空間」。</p>}
      <button {...networkProps} className={'settings-row ' + networkProps.className} disabled={action.busy} onClick={calculate}>
        {usage ? '重新計算' : '計算'}{!online && <small>需要網路</small>}</button>
      {calculating && <p role="status">正在計算用量…</p>}
      {usageError && <WarningLine>{usageError}</WarningLine>}
    </GroupCard>}
    {canCreate(user) && <FinePrint>所有行程在雲端共用 1 GiB 免費空間，照片佔大部分。計算時要讀取雲端資料，所以不會自動更新；新增大量照片後再按一次即可。</FinePrint>}
  </>
}
