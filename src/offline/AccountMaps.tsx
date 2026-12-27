import { FirebaseError } from 'firebase/app'
import type { User } from 'firebase/auth'
import { limit, query, type QuerySnapshot } from 'firebase/firestore'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { watchQuery } from '../firebase/subscriptions'
import type { Region } from '../model'
import { memberTrips, trips } from '../trips/data'
import { useOnline } from '../trips/online'
import { serverDocuments } from '../trips/server-data'
import { ActionButton, BottomSheet, CardAction, FinePrint, GroupCard, Icon, MoreMenu, TopBar, WarningLine } from '../ui/controls'
import { dateInputValue } from '../ui/date-label'
import { formatMB, loadManifest, savedManifest } from './catalog'
import { mapActions } from './map-actions'
import { activeMapJob, mapJobMessage, watchMapJob, type JobStatus, type MapRequest } from './map-jobs'
import { isSubmittedJob } from './prepare-state'
import { normalizeRegions, regionLabel } from './regions'
import { deleteArchive, listStored, watchArchives } from './storage'

type MapUse = { active: number; archived: number }
const unused: MapUse = { active: 0, archived: 0 }
const emptyJob: JobStatus = { job: null, state: null }
const usageError = '無法確認哪些行程正在使用地圖，請稍後重試。'

function countUsage(snapshot: QuerySnapshot) {
  const counts = new Map<string, MapUse>()
  for (const row of snapshot.docs) {
    const regions = normalizeRegions(row.get('offlineRegions'))
    if (!regions) throw new Error(usageError)
    for (const { file } of regions) {
      const count = counts.get(file) ?? { ...unused }
      if (row.get('status') === 'archived') count.archived++
      else count.active++
      counts.set(file, count)
    }
  }
  return counts
}

function readHostUsage(uid: string) {
  // Keep server reads off the live phone query so they cannot reuse its last snapshot.
  // A descending document ID sort would require an index missing in production.
  const target = query(memberTrips(uid), limit(1000))
  return serverDocuments(target, trips.path).then(countUsage)
}

function deleteMessage(error: unknown) {
  return error instanceof Error && !(error instanceof FirebaseError)
    ? error.message.replace(/^打包失敗/, '刪除失敗') : '刪除失敗，請稍後重試'
}

function DeleteMapSheet({ host, label, close, remove }: { host?: boolean; label: string; close: () => void; remove: () => void }) {
  return <BottomSheet hideClose title={host ? '從主機刪除地圖？' : '刪除這台裝置上的地圖？'} close={close}>
    <p>{host ? `已下載到裝置的「${label}」仍可離線使用。`
      : `沒有網路時，使用「${label}」的行程將看不到該範圍的底圖。可以在「準備離線」重新下載。`}</p>
    <GroupCard rows>
      <CardAction destructive onClick={remove}>{host ? '從主機刪除' : '刪除'}</CardAction>
      <CardAction onClick={close}>取消</CardAction>
    </GroupCard>
  </BottomSheet>
}

function HostMaps({ uid, client, regions, setRegions, online }: {
  uid: string; client: NonNullable<ReturnType<typeof mapActions>>; regions?: Region[];
  setRegions: (regions: Region[]) => void; online: boolean;
}) {
  const [usage, setUsage] = useState<Map<string, MapUse>>()
  const [usageUnavailable, setUsageUnavailable] = useState(false)
  const [hostError, setHostError] = useState('')
  const [status, setStatus] = useState(emptyJob)
  const [statusError, setStatusError] = useState('')
  const [monitor, setMonitor] = useState<{ initial?: JobStatus }>({})
  const [confirmation, setConfirmation] = useState<Region>()
  const [pending, setPending] = useState<string>()
  const [failure, setFailure] = useState<{ file: string; message: string }>()
  const seen = useRef<JobStatus>(undefined)
  const active = useRef<AbortController>(null)
  const reading = useRef<AbortController>(null)
  const stopWatch = useRef<() => void>(null)
  const revision = useRef(0)

  async function refreshManifest(signal: AbortSignal) {
    const id = ++revision.current
    const latest = await loadManifest(signal)
    if (signal.aborted || id !== revision.current) return
    if (latest.fetchedAt !== null) setRegions(latest.regions)
    setHostError(latest.fresh ? '' : '無法讀取伺服器地圖清單。')
  }

  useEffect(() => {
    setUsage(undefined)
    setUsageUnavailable(false)
    if (!online) return
    const controller = new AbortController()
    reading.current = controller
    void refreshManifest(controller.signal).catch(() => {})
    void readHostUsage(uid).then(counts => {
      if (!controller.signal.aborted) setUsage(counts)
    }).catch(() => {
      if (!controller.signal.aborted) setUsageUnavailable(true)
    })
    return () => controller.abort()
  }, [online, uid])

  function acceptStatus(value: JobStatus | Error) {
    if (value instanceof Error) { setStatusError(deleteMessage(value)); return }
    const previous = seen.current
    seen.current = value
    setStatus(value)
    setStatusError('')
    if (value.job?.id !== previous?.job?.id && activeMapJob(value.state)) setFailure(undefined)
    const signal = reading.current?.signal
    if (signal && !signal.aborted && value.job?.kind === 'delete' && value.state === 'succeeded' &&
        previous && (previous.job?.id !== value.job.id || activeMapJob(previous.state))) {
      void refreshManifest(signal).catch(() => {})
    }
  }

  const receive = useEffectEvent(acceptStatus)
  useEffect(() => {
    if (!online) {
      seen.current = undefined
      if (monitor.initial) setMonitor({})
      return
    }
    stopWatch.current = watchMapJob(client.status, receive, monitor)
    return () => { stopWatch.current?.(); stopWatch.current = null }
  }, [client, online, monitor])
  useEffect(() => () => active.current?.abort(), [])

  const busy = !!pending || activeMapJob(status.state)
  function remove(region: Region) {
    setConfirmation(undefined)
    if (active.current || busy || !navigator.onLine) return
    const controller = new AbortController()
    const { signal } = controller
    const initial = seen.current
    const previousId = initial ? initial.job?.id ?? null : undefined
    active.current = controller
    stopWatch.current?.()
    setPending(region.file)
    setFailure(undefined)
    void (async () => {
      let following: JobStatus | undefined
      let sentAt = Date.now()
      const request: MapRequest = { kind: 'delete', names: [region.name] }
      try {
        const result = await client.submit(async latest => {
          ++revision.current
          setRegions(latest)
          setHostError('')
          if (!latest.some(item => item.file === region.file)) return null
          const counts = await readHostUsage(uid)
          signal.throwIfAborted()
          setUsage(counts)
          if (counts.get(region.file)?.active) throw new Error('這張地圖仍有未封存的行程使用，無法從主機刪除。')
          sentAt = Date.now()
          return request
        }, signal)
        if (!result || signal.aborted) return
        if (result.outcome === 'uncertain' && !isSubmittedJob(result, request, { previousId, sentAt })) {
          throw new Error(mapJobMessage({ code: 'network' }))
        }
        following = result
        acceptStatus(result)
      } catch (error) {
        if (!signal.aborted) setFailure({ file: region.file, message: deleteMessage(error) })
      } finally {
        if (!signal.aborted) {
          active.current = null
          setPending(undefined)
          setMonitor(following ? { initial: following } : {})
        }
      }
    })()
  }

  const job = status.job?.kind === 'delete' ? status.job : undefined
  return <GroupCard title="主機上的地圖">
    {!online ? <FinePrint>需要網路</FinePrint> : <>
      {hostError && <WarningLine>{hostError}</WarningLine>}
      {usageUnavailable && <WarningLine>{usageError}</WarningLine>}
      {statusError && <WarningLine>{statusError}</WarningLine>}
      {regions?.length ? <ul className="map-files plain-list">{regions.map(region => {
        const count = usage && (usage.get(region.file) ?? unused)
        const affected = job?.maps.some(map => map.name === region.name)
        const deleting = pending === region.file || affected && activeMapJob(status.state)
        const error = failure?.file === region.file ? failure.message : affected && job?.state === 'failed' && !deleting
          ? deleteMessage(new Error(mapJobMessage(job.error ?? { code: 'failed' }))) : undefined
        const label = regionLabel(region)
        return <li key={region.file}>
          <div className="account-map-row">
            <div><strong>{label}</strong><small>約 {formatMB(region.sizeBytes)} · {dateInputValue(new Date(region.builtAt)).replaceAll('-', '/')} 打包
              {count && ` · ${count.active + count.archived} 個行程使用`}</small></div>
            {count && !count.active && <MoreMenu label={`${label}主機操作`} inline>
              <button className="danger" disabled={busy} onClick={() => setConfirmation(region)}>
                從主機刪除{busy && <small>處理中</small>}
              </button>
            </MoreMenu>}
          </div>
          {deleting && <p role="status" className="ui-fine-print">刪除中，約需 1 分鐘，完成後會自動更新</p>}
          {error && <WarningLine>{error}</WarningLine>}
        </li>
      })}</ul> : (regions || !hostError) && <FinePrint>{regions ? '主機上沒有地圖。' : '正在讀取主機上的地圖…'}</FinePrint>}
    </>}
    {online && !busy && confirmation && <DeleteMapSheet host label={regionLabel(confirmation)} close={() => setConfirmation(undefined)}
      remove={() => remove(confirmation)} />}
  </GroupCard>
}

export default function AccountMaps({ user, close }: { user: User; close: () => void }) {
  const online = useOnline()
  const client = useMemo(() => mapActions(user), [user])
  const [host, setHost] = useState(() => savedManifest()?.regions)
  const [phone, setPhone] = useState<Region[]>()
  const [usage, setUsage] = useState<Map<string, MapUse>>()
  const [space, setSpace] = useState<number>()
  const [readingError, setReadingError] = useState('')
  const [confirmation, setConfirmation] = useState<{ file: string; label: string }>()
  const [failure, setFailure] = useState<{ file: string; message: string }>()
  const deleting = useRef(false)
  useEffect(() => {
    let current = true
    let revision = 0
    const refresh = () => {
      const id = ++revision
      void listStored().then(items => {
        if (!current || id !== revision) return
        setPhone(items.map(item => item.region))
        setReadingError('')
      }).catch(() => { if (current && id === revision) setReadingError('無法讀取這台裝置上的地圖。') })
      void navigator.storage?.estimate?.().then(({ quota, usage }) => {
        if (current && id === revision && quota !== undefined) setSpace(Math.max(0, quota - (usage ?? 0)))
      }).catch(() => {})
    }
    refresh()
    const stop = watchArchives(refresh)
    const stopTrips = watchQuery(memberTrips(user.uid), trips.path, snapshot => {
      try {
        setUsage(snapshot.metadata.fromCache && snapshot.empty ? undefined : countUsage(snapshot))
      } catch { setUsage(undefined) }
    }, retrying => { if (retrying) setUsage(undefined) })
    return () => { current = false; stop(); stopTrips() }
  }, [user.uid])

  async function remove(file: string) {
    setConfirmation(undefined)
    if (deleting.current) return
    deleting.current = true
    setFailure(undefined)
    try { await deleteArchive(file) }
    catch { setFailure({ file, message: '無法刪除這台裝置上的地圖，請稍後重試。' }) }
    finally { deleting.current = false }
  }

  return <section className="offline-maps account-maps">
    <TopBar className="page-topbar" title={<h1>離線地圖</h1>}
      leading={<ActionButton variant="icon" aria-label="返回帳號設定" onClick={close}><Icon name="back" /></ActionButton>} />
    <GroupCard title="這台裝置上的地圖">
      {readingError && <WarningLine>{readingError}</WarningLine>}
      {phone?.length ? <ul className="map-files plain-list">{phone.map(region => {
        const label = regionLabel(region, host?.find(item => item.file === region.file))
        const count = usage && (usage.get(region.file) ?? unused)
        const detail = !count ? '無法確認使用的行程' : count.active ? `${count.active + count.archived} 個行程使用`
          : count.archived ? '只有已封存的行程使用' : '沒有行程使用'
        return <li key={region.file}>
          <div className="account-map-row">
            <div><strong>{label}</strong><small>約 {formatMB(region.sizeBytes)} · {detail}</small></div>
            <MoreMenu label={`${label}裝置操作`} inline><button className="danger" onClick={() => {
              if (!count || count.active) setConfirmation({ file: region.file, label })
              else void remove(region.file)
            }}>刪除</button></MoreMenu>
          </div>
          {failure?.file === region.file && <WarningLine>{failure.message}</WarningLine>}
        </li>
      })}</ul> : !readingError && <FinePrint>{phone ? '這台裝置還沒有下載地圖。' : '正在讀取這台裝置上的地圖…'}</FinePrint>}
    </GroupCard>
    {client && <HostMaps uid={user.uid} client={client} regions={host} setRegions={setHost} online={online} />}
    <FinePrint>剩餘空間 {space === undefined ? '無法估計' : formatMB(space)}</FinePrint>
    {confirmation && <DeleteMapSheet label={confirmation.label} close={() => setConfirmation(undefined)}
      remove={() => void remove(confirmation.file)} />}
  </section>
}
