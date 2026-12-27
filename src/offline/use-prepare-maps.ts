import type { User } from 'firebase/auth'
import { FirebaseError } from 'firebase/app'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { Region } from '../model'
import { isDatabaseClosingError } from '../navigation'
import { memberTrips, trips, type TripEntry } from '../trips/data'
import { offlineHint } from '../trips/online'
import { useScreenSignal } from '../trips/ui'
import { pendingAction } from '../trips/pending-action'
import { serverDocuments } from '../trips/server-data'
import { loadManifest, type Manifest } from './catalog'
import { joinTripMaps, mapLimitMessage, removeTripMap } from './edit-regions'
import { mapActions } from './map-actions'
import { activeMapJob, failedMapBounds, jobForTrip, mapJobMessage, rememberTooLarge, retryLabel, watchMapJob,
  type JobStatus, type MapJob, type MapRequest } from './map-jobs'
import { allocateMapNames } from './map-names'
import { missingMapPlaces, planOfflineMaps, type MapGroup } from './map-plan'
import type { PlanningData } from './prepare-data'
import { buildProgress, failedTripBuild, isNewMapJob, isOldMap, isSubmittedJob, jobClockTolerance, tripMapRows } from './prepare-state'
import { savePreparation } from './preparation-record'
import { mapFileName, normalizeRegions, regionLimit, validMapLabel } from './regions'
import { downloadMaps, installedRegions, listStored, todayUsage, watchArchives, type DownloadProgress } from './storage'

const unread: Manifest = { regions: [], fresh: false, fetchedAt: null }
const noJob: JobStatus = { job: null, state: null }
const manifestError = '無法讀取伺服器地圖清單。'
const groupKey = (group: MapGroup) => group.bbox.join(',')
const message = (error: unknown, otherwise: string) =>
  error instanceof Error && !(error instanceof FirebaseError) ? error.message : otherwise
type Titles = Awaited<ReturnType<NonNullable<ReturnType<typeof mapActions>>['titles']>>
type BuildIntent = { rebuild: string[]; previousId?: string | null; sentAt: number }
type DownloadFailure = { file?: string; message: string; remaining: Region[] }

export function usePrepareMaps(trip: TripEntry, user: User, planning: Partial<PlanningData>, online: boolean) {
  const owner = trip.ownerUid === user.uid
  const editable = owner && trip.status === 'active'
  const client = useMemo(() => editable ? mapActions(user) : undefined, [editable, user])
  const regions = useMemo(() => normalizeRegions(trip.offlineRegions), [trip.offlineRegions])
  const [manifest, setManifest] = useState<Manifest>()
  const [checkingHost, setCheckingHost] = useState(true)
  const [installed, setInstalled] = useState<Region[]>()
  const [storageError, setStorageError] = useState('')
  const [used, setUsed] = useState(0)
  const [space, setSpace] = useState<number>()
  const [jobStatus, setJobStatus] = useState<JobStatus>(noJob)
  const [monitor, setMonitor] = useState<{ initial?: JobStatus }>({})
  const [checkingJob, setCheckingJob] = useState(!!client && online)
  const [lastSuccess, setLastSuccess] = useState<MapJob>()
  const [observedProgress, setObservedProgress] = useState<{ id: string; value: number }>()
  const [jobError, setJobError] = useState('')
  const [buildError, setBuildError] = useState<(BuildIntent & { message: string })>()
  const [error, setError] = useState('')
  const [lastDownloadFailure, setDownloadFailure] = useState<DownloadFailure>()
  const [progress, setProgress] = useState<DownloadProgress>()
  const [operation, setOperation] = useState<'build' | 'join' | 'download' | 'remove'>()
  const [waiting, setWaiting] = useState<string>()
  const screen = useScreenSignal()
  const [waitForWrite] = useState(() => pendingAction(setWaiting, screen))
  const [titles, setTitles] = useState<Record<string, Titles[number]>>({})
  const [labels, setLabels] = useState<Record<string, string>>({})
  const [tooLarge, setTooLarge] = useState(failedMapBounds)
  const active = useRef<AbortController>(null)
  const reading = useRef<AbortController>(null)
  const stopWatch = useRef<() => void>(null)
  const seenJob = useRef<JobStatus | undefined>(undefined)
  const checkedSince = useRef(Date.now())
  const phoneRevision = useRef(0)
  const hostRevision = useRef(0)

  const makePlan = (host: readonly Region[], current: readonly Region[]) => planOfflineMaps(
    planning.places ?? [], current, host, planning.legs, planning.options, tooLarge,
  )
  const host = manifest ?? unread
  const planningReady = !!(planning.places && planning.legs && planning.options)
  const plan = useMemo(() => editable && regions && host.fetchedAt !== null && planningReady
    ? planOfflineMaps(planning.places ?? [], regions, host.regions, planning.legs, planning.options, tooLarge)
    : undefined, [editable, regions, host, planningReady, planning, tooLarge])
  const rows = useMemo(() => tripMapRows(regions ?? [], host, installed ?? []), [regions, host, installed])

  async function refreshHost(signal: AbortSignal) {
    const revision = ++hostRevision.current
    setCheckingHost(true)
    try {
      const value = await loadManifest(signal)
      if (!signal.aborted && revision === hostRevision.current) setManifest(value)
    } finally {
      if (!signal.aborted && revision === hostRevision.current) setCheckingHost(false)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    reading.current = controller
    checkedSince.current = Date.now()
    void refreshHost(controller.signal).catch(() => {})
    return () => controller.abort()
  }, [online, trip.id])

  async function refreshPhone(signal?: AbortSignal) {
    const revision = ++phoneRevision.current
    try {
      const [saved, bytes, estimate] = await Promise.all([
        installedRegions(signal), todayUsage().catch(() => 0), navigator.storage?.estimate?.().catch(() => undefined),
      ])
      if (signal?.aborted || revision !== phoneRevision.current) return
      setInstalled(saved)
      setUsed(bytes)
      setSpace(estimate?.quota === undefined ? undefined : Math.max(0, estimate.quota - (estimate.usage ?? 0)))
      setStorageError('')
    } catch {
      if (!signal?.aborted && revision === phoneRevision.current) setStorageError('無法讀取裝置儲存資訊。')
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    const refresh = () => { void refreshPhone(controller.signal) }
    refresh()
    const release = watchArchives(refresh)
    return () => { controller.abort(); release(); active.current?.abort(); active.current = null }
  }, [trip.id])

  function acceptStatus(value: JobStatus | Error) {
    setCheckingJob(false)
    if (value instanceof Error) { setJobError(value.message); return }
    const prior = seenJob.current
    seenJob.current = value
    setJobStatus(value)
    setJobError('')
    const job = value.job
    const running = activeMapJob(value.state)
    const belongs = jobForTrip(value, regions ?? [], plan?.missing ?? []) === 'trip'
    setBuildError(failure => {
      if (!failure || (job && job.id === failure.previousId)) return failure
      if (failure.rebuild.length) {
        const related = job?.kind === 'build' && job.maps.some(map =>
          failure.rebuild.some(file => mapFileName(file) === map.name))
        return running || related ? undefined : failure
      }
      return belongs && job && isNewMapJob(job, failure) ? undefined : failure
    })
    if (!job) return
    setObservedProgress(previous => buildProgress(job, previous))
    if (job.state === 'succeeded') {
      setLastSuccess(job)
      if (prior?.job?.id !== job.id
        ? Date.parse(job.finishedAt ?? '') >= checkedSince.current - jobClockTolerance
        : activeMapJob(prior.state)) {
        const signal = reading.current?.signal
        if (signal && !signal.aborted) void refreshHost(signal).catch(() => {})
      }
    }
  }

  const receiveStatus = useEffectEvent(acceptStatus)
  useEffect(() => {
    if (!client || !online) {
      setCheckingJob(false)
      if (monitor.initial) setMonitor({})
      return
    }
    setCheckingJob(!monitor.initial)
    stopWatch.current = watchMapJob(client.status, receiveStatus, monitor)
    return () => { stopWatch.current?.(); stopWatch.current = null }
  }, [client, online, trip.id, monitor])

  const disposition = jobForTrip(jobStatus, regions ?? [], plan?.missing ?? [])
  const job = jobStatus.job
  const building = activeMapJob(jobStatus.state) && disposition === 'trip'
  const foreignJob = activeMapJob(jobStatus.state) && disposition !== 'trip'
  const activeBuild = building ? job : null
  const groups = plan?.groups ?? []
  const available = plan?.selected ?? []
  const groupKeys = groups.map(groupKey).join('|')
  const failedJob = useMemo(() => failedTripBuild(jobStatus, regions ?? [], host,
    plan?.groups.flatMap(group => group.places) ?? []) ?? null, [jobStatus, regions, host, plan])
  const rebuildWarnings = new Map<string, string>()
  if (editable && job?.kind === 'build' && job.state === 'failed') {
    const names = new Set(job.maps.map(map => map.name))
    for (const row of rows) {
      const name = mapFileName(row.region.file)
      if (!name || !names.has(name) || !host.regions.some(region => region.name === name)) continue
      const reason = job.error?.name && job.error.name !== name ? undefined : job.error
      rebuildWarnings.set(row.region.file, mapJobMessage(reason ?? { code: 'failed' }, undefined, true))
    }
  }
  if (buildError) for (const file of buildError.rebuild) rebuildWarnings.set(file, buildError.message)
  const recap = (buildError && !buildError.rebuild.length && (!plan || groups.length) ? buildError.message : '') ||
    (failedJob && mapJobMessage(failedJob.error ?? { code: 'failed' })) || ''

  useEffect(() => {
    if (plan && !plan.groups.length && buildError && !buildError.rebuild.length) setBuildError(undefined)
  }, [plan, buildError])

  useEffect(() => {
    if (!failedJob || host.fetchedAt === null) return
    const bounds = rememberTooLarge(failedJob, host.regions)
    if (bounds) setTooLarge(previous => previous.some(item => item.join() === bounds.join()) ? previous : [...previous, bounds])
  }, [failedJob, host])

  useEffect(() => {
    if (!plan || !online || !host.fresh || checkingHost) return
    savePreparation(user.uid, trip.id, { missingMaps: plan.groups.length + plan.selected.length })
  }, [host, online, plan, trip.id, user.uid, checkingHost])

  const resolveTitles = useEffectEvent(async (signal: AbortSignal) => {
    if (!client) return
    const missing = online ? groups.filter(group => !titles[groupKey(group)]) : groups
    if (!missing.length) return
    const values = await client.titles(missing, signal, online)
    if (!signal.aborted) setTitles(previous => ({
      ...previous, ...Object.fromEntries(missing.map((group, index) => [groupKey(group), values[index]])),
    }))
  })
  useEffect(() => {
    const controller = new AbortController()
    if (operation !== 'build') void resolveTitles(controller.signal).catch(() => {})
    return () => controller.abort()
  }, [groupKeys, online, client, operation === 'build'])

  function namedGroups(list: readonly MapGroup[], catalog = host.regions, owned = regions ?? [], phone = installed ?? [],
    resolved = titles) {
    const hints = list.map(group => resolved[groupKey(group)] ?? { english: '', country: '', label: '地圖' })
    const names = allocateMapNames(hints.map((hint, index) => ({
      ...hint, label: labels[groupKey(list[index])] ?? retryLabel(list[index].bbox, failedJob) ?? hint.label,
    })), catalog, owned, phone)
    return list.map((group, index) => ({
      ...names[index], bbox: group.bbox, city: hints[index].label,
      named: !!resolved[groupKey(group)],
    }))
  }

  async function perform(kind: NonNullable<typeof operation>, work: (signal: AbortSignal) => Promise<void>,
    report: (message: string) => void = setError) {
    if (active.current) return
    if (!navigator.onLine) { report(offlineHint); return }
    const controller = new AbortController()
    const { signal } = controller
    active.current = controller
    setOperation(kind)
    setError('')
    try { await work(signal) }
    catch (reason) {
      if (!signal.aborted && !isDatabaseClosingError(reason)) report(message(reason, '離線地圖操作失敗。'))
    } finally {
      if (!signal.aborted && active.current === controller) { active.current = null; setOperation(undefined) }
    }
  }

  const limit = (plan?.totalMaps ?? 0) > regionLimit
  const buildDisabled = !online ? '需要網路' : foreignJob ? disposition === 'other' ? '正在打包其他地圖' : '處理中'
    : checkingJob || building || checkingHost ? '處理中' : undefined
  const groupBuildDisabled = buildDisabled || (limit ? mapLimitMessage
    : groups.some(group => !titles[groupKey(group)]) ? '處理中' : undefined)

  function build(rebuild: string[] = []) {
    if (!client || (rebuild.length ? buildDisabled : groupBuildDisabled) || host.fetchedAt === null || !regions) return
    const previous = seenJob.current
    const wanted = { rebuild, previousId: previous ? previous.job?.id ?? null : undefined, sentAt: Date.now() }
    void perform('build', async signal => {
      let sent: { request: MapRequest; sentAt: number; previousId?: string | null } | undefined
      stopWatch.current?.()
      setBuildError(undefined)
      let following: JobStatus | undefined
      try {
        const result = await client.submit(async current => {
          setManifest({ regions: current, fetchedAt: Date.now(), fresh: true })
          let maps
          if (rebuild.length) {
            maps = current.filter(item => rebuild.includes(item.file)).slice(0, regionLimit).map(region => ({
              name: mapFileName(region.file)!, bbox: region.bbox, label: region.label ?? region.name,
            }))
            if (!maps.length) throw new Error('這張地圖已從主機刪除')
          } else {
            const latest = makePlan(current, regions)
            if (latest.totalMaps > regionLimit) throw new Error(mapLimitMessage)
            if (!latest.groups.length) return null
            const [owned, phone] = await Promise.all([
              serverDocuments(memberTrips(user.uid), trips.path), listStored(),
            ])
            signal.throwIfAborted()
            const reserved = owned.docs.filter(row => row.get('ownerUid') === user.uid)
              .flatMap(row => normalizeRegions(row.get('offlineRegions')) ?? [])
            const unknown = latest.groups.filter(group => !titles[groupKey(group)])
            const newTitles = unknown.length ? await client.titles(unknown, signal) : []
            const resolved = { ...titles, ...Object.fromEntries(unknown.map((group, index) => [groupKey(group), newTitles[index]])) }
            maps = namedGroups(latest.groups, current, [...reserved, ...regions], phone.map(item => item.region), resolved)
              .map(({ name, label, bbox }) => ({ name, label, bbox }))
          }
          const request = { kind: 'build', maps } as const
          wanted.sentAt = Date.now()
          sent = { request, sentAt: wanted.sentAt, previousId: wanted.previousId }
          return request
        }, signal)
        if (!result || signal.aborted) return
        if (result.outcome === 'uncertain' && (!sent || !isSubmittedJob(result, sent.request, sent))) {
          throw new Error(mapJobMessage({ code: 'network' }))
        }
        following = result
        acceptStatus(result)
      } finally {
        if (!signal.aborted && navigator.onLine) {
          setMonitor({ initial: following ?? seenJob.current ?? noJob })
        }
      }
    }, text => setBuildError({ ...wanted, message: text }))
  }

  async function receiveMaps(list: Region[], signal: AbortSignal) {
    if (!list.length) return
    setOperation('download')
    setDownloadFailure(undefined)
    let last: DownloadProgress | undefined
    try {
      await downloadMaps(list, signal, value => { last = value; setProgress(value) }, !owner, latest => {
        ++hostRevision.current
        setManifest(latest)
        setCheckingHost(false)
      })
    } catch (reason) {
      if (!signal.aborted) {
        setDownloadFailure({
          file: last?.region.file ?? list[0].file,
          message: message(reason, '下載中斷，有網路時按繼續下載'),
          remaining: list,
        })
      }
    } finally {
      if (!signal.aborted) {
        setProgress(undefined)
        await refreshPhone(signal)
      }
    }
  }

  function join(allowPartial: boolean) {
    if (!editable || host.fetchedAt === null || !plan || building) return
    void perform('join', async signal => {
      const latest = await loadManifest(signal)
      signal.throwIfAborted()
      setManifest(latest)
      if (!latest.fresh) throw new Error(manifestError)
      let added: Region[] = []
      await waitForWrite(async () => {
        added = await joinTripMaps(trip.id, latest.regions, current => {
          const selection = makePlan(latest.regions, current)
          if (!allowPartial && selection.groups.length) return []
          if (!allowPartial && selection.totalMaps > regionLimit) throw new Error(mapLimitMessage)
          return selection.selected.map(item => item.region)
        })
      }, 'join')
      signal.throwIfAborted()
      await receiveMaps(added, signal)
    })
  }

  const newDownloads = rows.filter(row => !row.saved && !row.removed).map(row => row.region)
  const updates = rows.filter(row => row.update).map(row => row.region)
  const old = editable ? rows.filter(row => !row.removed && isOldMap(row.region) &&
    host.regions.some(item => item.file === row.region.file)).map(row => row.region) : []
  const downloadFailure = rows.some(row => row.region.file === lastDownloadFailure?.file && !row.removed)
    ? lastDownloadFailure : undefined
  const unfinished = lastDownloadFailure?.remaining.flatMap(item => {
    const row = rows.find(row => row.region.file === item.file)
    return row && !row.removed && (!row.saved || row.update) ? [row.region] : []
  }) ?? []

  return {
    editable, authorized: !!client, regions, host, rows, installed, storageError, used, space, checkingHost, jobError,
    error, checkingJob, plan, groups, available, building, activeBuild, lastSuccess, progress: observedProgress?.value ?? 0,
    recap, retryBuild: !!recap && !building && !!groups.length, rebuildWarnings,
    buildDisabled, groupBuildDisabled, operation, waiting, downloadProgress: progress,
    newDownloads, updates, old, unfinished, downloadFailure, named: namedGroups(groups), manifestError,
    companionMissing: !owner && trip.status === 'active' && planning.places && regions
      ? missingMapPlaces(planning.places, regions, host.fetchedAt === null ? regions : host.regions).length : 0,
    build, join,
    download: (list: Region[]) => void perform('download', signal => receiveMaps(list, signal)),
    remove: (file: string) => void perform('remove', () => waitForWrite(() => removeTripMap(trip.id, file), file)),
    rename: (group: MapGroup, label: string) => {
      if (validMapLabel(label)) setLabels(previous => ({ ...previous, [groupKey(group)]: label.trim() }))
    },
  }
}
