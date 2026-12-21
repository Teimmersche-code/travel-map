import { collection, getDocFromCache, getDocsFromCache } from 'firebase/firestore'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { waitForServerSnapshots } from '../firebase/server-readiness'
import type { Region } from '../model'
import { synchronizePhotos } from '../photos/cache'
import { photoDownloadReporter, photosRef } from '../photos/data'
import { tripRef } from '../trips/data'
import { offlineHint } from '../trips/online'
import { hasUpdate, parseManifest } from './catalog'
import { isRegionList } from './regions'
import { listStored, readBlob } from './storage'
import { watchQuery } from '../firebase/subscriptions'
import { ActionButton, GroupCard, Icon, TopBar, WarningLine } from '../ui/controls'
import { isDatabaseClosingError } from '../navigation'

type PhotoResult = { id: string; name: string; count: number; state: 'waiting' | 'ready' | 'failed' }
type MapResult = { region: Region; state: '已下載' | '需下載' | '需更新' }

async function whileActive<T>(work: Promise<T>, signal: AbortSignal) {
  let stop: () => void = () => {}
  const cancelled = new Promise<never>((_, reject) => {
    const abort = () => reject(signal.reason)
    stop = () => signal.removeEventListener('abort', abort)
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
  })
  try { return await Promise.race([work, cancelled]) }
  finally { stop() }
}

function withDeadline(signal: AbortSignal) {
  return AbortSignal.any([signal, AbortSignal.timeout(30_000)])
}

async function checkMaps(regions: unknown, signal: AbortSignal): Promise<MapResult[]> {
  if (!isRegionList(regions)) throw new Error('行程的離線地圖清單格式錯誤。')
  if (!regions.length) return []
  const [stored, response] = await Promise.all([
    listStored(), fetch('/tiles/manifest.json', { signal, cache: 'no-cache' }),
  ])
  if (!response.ok) throw new Error('無法讀取伺服器地圖清單。')
  const manifest = parseManifest(await response.json())
  const results: MapResult[] = []
  for (const region of regions) {
    signal.throwIfAborted()
    const local = stored.find(item => item.region.file === region.file)
    const remote = manifest.find(item => item.file === region.file)
    const valid = local && await readBlob(local).then(() => true, () => false)
    const update = local && (hasUpdate(region, local.region) || (remote && hasUpdate(remote, local.region)))
    results.push({ region, state: valid ? update ? '需更新' : '已下載' : '需下載' })
  }
  return results
}

export default function PrepareOffline({ tripId, owner, online, close, openMaps, fromSettings, restoreError }: {
  tripId: string; owner: boolean; online: boolean; close: () => void; openMaps: () => void; fromSettings?: boolean; restoreError?: string;
}) {
  const active = useRef<AbortController>(null)
  const [busy, setBusy] = useState(true)
  const [data, setData] = useState(false)
  const [photos, setPhotos] = useState<PhotoResult[]>()
  const [maps, setMaps] = useState<MapResult[]>()
  const [message, setMessage] = useState('')
  const [mapError, setMapError] = useState('')

  async function run(retry: boolean) {
    if (active.current) return
    if (!navigator.onLine) { setMessage(offlineHint); setBusy(false); return }
    const controller = new AbortController()
    const signal = controller.signal
    active.current = controller
    setBusy(true)
    setMessage('')
    setMapError('')
    setMaps(undefined)
    setData(false)
    if (!retry) setPhotos(undefined)
    const ref = tripRef(tripId)
    const places = collection(ref, 'places')
    const collections = ['days', 'places', 'legs', 'legOptions'].map(name => collection(ref, name))
    // Trip settings do not have the map screen's live itinerary subscriptions.
    const stop = fromSettings ? collections.map(ref => watchQuery(ref, ref.path, () => {}, () => {})) : []
    function update(row: PhotoResult) {
      if (!signal.aborted) setPhotos(previous => previous?.map(item => item.id === row.id ? row : item))
    }
    try {
      await waitForServerSnapshots([ref.path, ...collections.map(ref => ref.path)], withDeadline(signal))
      const [trip, placeRows] = await whileActive(Promise.all([getDocFromCache(ref), getDocsFromCache(places)]), withDeadline(signal))
      setData(true)
      const visited = new Map(retry ? photos?.filter(row => row.state === 'ready').map(row => [row.id, row]) : [])
      const plan = placeRows.docs.map<PhotoResult>(place => visited.get(place.id) ?? {
        id: place.id, name: String(place.get('name') ?? place.id), count: 0, state: 'waiting',
      })
      setPhotos(plan)
      for (const row of plan) {
        if (row.state === 'ready') continue
        signal.throwIfAborted()
        const ref = photosRef(tripId, row.id)
        const timeout = withDeadline(signal)
        let count = 0
        try {
          const result = await whileActive(synchronizePhotos(ref, {
            online: true, signal: timeout, received: photoDownloadReporter(ref, owner),
            counted: total => { count = total; update({ ...row, count }) },
          }), timeout)
          update({ ...row, count: result.ids.length, state: 'ready' })
        } catch (error) {
          if (isDatabaseClosingError(error)) return
          signal.throwIfAborted()
          update({ ...row, count, state: 'failed' })
        }
      }
      const timeout = withDeadline(signal)
      try { setMaps(await whileActive(checkMaps(trip.get('offlineRegions'), timeout), timeout)) }
      catch (error) {
        signal.throwIfAborted()
        setMapError(error instanceof Error ? error.message : '無法核對離線地圖。')
      }
    } catch (error) {
      if (isDatabaseClosingError(error)) return
      if (active.current === controller) setMessage(signal.aborted
        ? String(signal.reason?.message || '已取消準備離線。')
        : '無法確認行程資料，請確認網路後重試。')
    } finally {
      stop.forEach(release => release())
      if (active.current === controller) { active.current = null; setBusy(false) }
    }
  }

  const startOnOpen = useEffectEvent(() => { void run(false) })
  useEffect(() => {
    startOnOpen()
    return () => { active.current?.abort(); active.current = null }
  }, [tripId])
  useEffect(() => {
    if (!online) active.current?.abort(new Error(offlineHint))
  }, [online])
  const ready = photos?.filter(row => row.state === 'ready') ?? []
  const failed = photos?.filter(row => row.state === 'failed') ?? []
  const sum = (rows: PhotoResult[]) => rows.reduce((total, row) => total + row.count, 0)
  const photosComplete = photos && ready.length === photos.length
  const mapActions = [...new Set(maps?.map(result => result.state).filter(state => state !== '已下載'))]
  const needsMaps = !!mapActions.length || !!mapError
  const retry = !!failed.length || !!message || !!mapError
  const complete = !busy && data && photosComplete && maps && !needsMaps && !retry
  function status(done: boolean, working: boolean, attention: boolean) {
    return <span className={attention ? 'danger-text' : ''} aria-hidden="true">{attention ? '⚠' : done ? '✓' : working ? '◔' : '○'}</span>
  }
  return <section className="offline-maps prepare-offline" aria-label="準備離線">
    <TopBar className="page-topbar" title={<h2>準備離線</h2>}
      leading={<ActionButton variant="icon" aria-label="關閉準備離線" onClick={close}><Icon name="back" /></ActionButton>} />
    {restoreError && <WarningLine>{restoreError}</WarningLine>}
    {complete && <p role="status"><strong>可以離線使用了</strong></p>}
    <GroupCard><div className="prepare-steps" role="status">
      <div>{status(data, busy && !data, !!message && !data)} <span>行程資料 <small>{data ? '完成' : busy ? '進行中' : '未完成'}</small></span></div>
      <div>{status(!!photosComplete, !!photos && busy, failed.length > 0)} <span>照片 {sum(ready)}/{sum(photos ?? [])}
        <small>{photosComplete ? '完成' : failed.length ? '需處理' : photos && busy ? '進行中' : '未開始'}</small>
        <progress max={photos?.length || 1} value={photosComplete && !photos?.length ? 1 : ready.length} /></span></div>
      <div>{status(!!maps && !needsMaps, !!photosComplete && busy, needsMaps)} <span>離線地圖
        <small>{mapActions.join('、') || (mapError ? '需處理' : maps ? '完成' : photosComplete && busy ? '進行中' : '未開始')}</small></span></div>
    </div></GroupCard>
    {message && <WarningLine>{message}</WarningLine>}
    {mapError && <WarningLine>{mapError}</WarningLine>}
    {!!failed.length && <ul aria-label="照片準備失敗的地點">{failed.map(row => <li key={row.id}>{row.name}的照片準備失敗</li>)}</ul>}
    {!!maps?.length && <ul>{maps.map(({ region, state }) => <li key={region.file}>{region.name} · {state}</li>)}</ul>}
    <div className="buttons">
      {busy ? <button onClick={() => active.current?.abort(new Error('已取消準備離線。'))}>取消準備離線</button>
        : retry && <ActionButton variant="primary" disabled={!online} onClick={() => void run(true)}>重試{!online && <small>需要網路</small>}</ActionButton>}
      {!busy && needsMaps && <ActionButton variant={retry ? 'secondary' : 'primary'} onClick={openMaps}>開啟離線地圖</ActionButton>}
      {complete && <ActionButton variant="primary" onClick={close}>完成</ActionButton>}
    </div>
  </section>
}
