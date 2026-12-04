import type { User } from 'firebase/auth'
import { query, where } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { cacheClearResult, clearTripCache, pendingCacheChanges, waitForCacheWrites } from './firebase/clear-cache'
import { estimateUsage } from './firebase/usage'
import { firestoreStorageLimit } from './firebase/usage-estimate'
import { formatMB } from './offline/catalog'
import { canCreate, trips } from './trips/data'
import { offlineHint, useOnline } from './trips/online'
import { serverDocuments } from './trips/server-data'
import { useAction } from './trips/ui'

function takeClearResult() {
  const result = sessionStorage.getItem(cacheClearResult)
  sessionStorage.removeItem(cacheClearResult)
  return result
}

export default function AccountStorage({ user }: { user: User }) {
  const online = useOnline()
  const action = useAction()
  const [clearResult] = useState(takeClearResult)
  const [used, setUsed] = useState<number>()
  const [pending, setPending] = useState<number>()
  const [usage, setUsage] = useState<Awaited<ReturnType<typeof estimateUsage>>>()
  const [calculating, setCalculating] = useState(false)
  const [clearing, setClearing] = useState(false)
  const { uid } = user
  useEffect(() => {
    let current = true
    void navigator.storage?.estimate?.().then(result => { if (current) setUsed(result.usage) }).catch(() => {})
    return () => { current = false }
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
    }, '無法清除手機上的離線資料，請確認連線後再試一次。')
  }

  function calculate() {
    if (!online || !navigator.onLine) { action.setError(offlineHint); return }
    void action.run(async () => {
      setCalculating(true)
      try { setUsage(await estimateUsage(uid)) } finally { setCalculating(false) }
    }, '無法計算 Firestore 用量，請確認連線後再試一次。')
  }

  const networkProps = { className: online ? '' : 'needs-network', 'aria-disabled': !online }
  return <>
    <section><h2>手機上的離線資料</h2>
      <p>{used === undefined ? '無法估計用量' : '約 ' + formatMB(used)}（包含行程資料、照片與離線地圖）</p>
      <button {...networkProps} aria-disabled={!online || pending !== 0} disabled={action.busy || online && pending !== 0} onClick={clear}>
        清除手機上的離線資料
      </button>
      {pending === undefined && <p role="status">正在確認未同步的變更…</p>}
      {!!pending && <p role="status">還有 {pending} 筆變更未同步，請連網同步後再清除</p>}
      {clearing && <p role="status">正在清除手機上的離線資料…</p>}
      {clearResult === 'cleared' && <p role="status">已清除。請對即將使用的行程重新執行「準備離線」。</p>}
      {clearResult === 'failed' && <p role="alert">無法清除離線資料。請先關閉其他已開啟的旅遊地圖頁面，再試一次。</p>}
    </section>
    {canCreate(user) && <section><h2>Firestore 儲存用量估計</h2>
      <button {...networkProps} disabled={action.busy} onClick={calculate}>計算用量</button>
      {calculating && <p role="status">正在計算用量…</p>}
      {usage && <><p role="status">約 {formatMB(usage.bytes)}／1 GiB（{(usage.bytes * 100 / firestoreStorageLimit)
        .toLocaleString('zh-TW', { maximumFractionDigits: 2 })}%）· 照片 {usage.photos} 張 · 估計值</p>
        <ul>{usage.trips.map(trip => <li key={trip.id}>{trip.name} · 約 {formatMB(trip.bytes)} · 照片 {trip.photos} 張</li>)}</ul>
      </>}
    </section>}
    {action.error && <p role="alert">{action.error}</p>}
  </>
}
