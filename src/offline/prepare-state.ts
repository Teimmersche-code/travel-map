import type { Region } from '../model/index.ts'
import { deletedFromHost, hasUpdate, type Manifest } from './catalog.ts'
import { jobForTrip, type JobStatus, type MapJob, type MapRequest } from './map-jobs.ts'
import type { MapPlace } from './map-plan.ts'
import { regionLabel } from './regions.ts'

export function tripMapRows(trip: readonly Region[], manifest: Manifest, installed: readonly Region[]) {
  const local = new Map(installed.map(region => [region.file, region]))
  const host = new Map(manifest.regions.map(region => [region.file, region]))
  return trip.map(region => {
    const saved = local.get(region.file)
    const remote = host.get(region.file)
    const removed = deletedFromHost(region, manifest)
    return {
      region: remote ?? region, saved, removed, label: regionLabel(region, remote),
      update: !!saved && !!remote && hasUpdate(remote, saved),
    }
  })
}

type DownloadActions = { retryDownload: number; download: number; update: number }

function downloadAction({ retryDownload, download, update }: DownloadActions) {
  if (retryDownload) return 'retryDownload'
  if (download) return 'download'
  if (update) return 'update'
}

export function prepareAction({ retryBuild, build, join, building, ready, ...downloads }: DownloadActions & {
  retryBuild: boolean; build: number; join: number; building: boolean; ready: boolean;
}) {
  if (retryBuild) return 'retryBuild'
  if (build && !building) return 'build'
  if (join && !building) return 'join'
  return downloadAction(downloads) ?? (!building && ready ? 'done' : undefined)
}

export function prepareSecondaryAction({ join, ...downloads }: DownloadActions & { join: number }) {
  return join ? 'join' : downloadAction(downloads)
}

export function failedTripBuild(status: JobStatus, trip: readonly Region[], host: Manifest, missing: readonly MapPlace[]) {
  const { job } = status
  if (job?.kind !== 'build' || job.state !== 'failed' || host.fetchedAt === null) return
  const existing = new Set(host.regions.map(region => region.name))
  const maps = job.maps.filter(map => !existing.has(map.name))
  const build = { ...job, maps }
  if (jobForTrip({ ...status, job: build }, trip, missing) === 'trip') return build
}

export function settingsReminder({ failed, building, missing, download, update }: {
  failed: boolean; building: boolean; missing: number; download: number; update: number;
}) {
  if (failed) return { label: '打包失敗', danger: true }
  if (building) return { label: '打包中' }
  if (missing) return { label: `缺 ${missing} 張地圖` }
  if (download) return { label: `${download} 張地圖未下載` }
  if (update) return { label: `${update} 張地圖有新版本` }
}

export const jobClockTolerance = 120_000

export function isNewMapJob(job: MapJob, { sentAt, previousId }: { sentAt: number; previousId?: string | null }) {
  return previousId === undefined
    ? Math.abs(Date.parse(job.requestedAt) - sentAt) <= jobClockTolerance
    : job.id !== previousId
}

export function isSubmittedJob(result: JobStatus, request: MapRequest, { sentAt, previousId }: {
  sentAt: number; previousId?: string | null;
}) {
  const { job } = result
  if (!job || job.kind !== request.kind) return false
  if (!isNewMapJob(job, { sentAt, previousId })) return false
  if (request.kind === 'delete') {
    return request.names.length === job.maps.length && request.names.every(name => job.maps.some(map => map.name === name))
  }
  return request.maps.length === job.maps.length && request.maps.every(map => job.maps.some(
    item => item.name === map.name && item.bbox?.every((value, index) => value === map.bbox[index]),
  ))
}

const progressByStep: Record<string, number> = { prepare: 0.03, download: 0.1, build: 0.7, save: 0.89, publish: 0.96 }

export function buildProgress(job: MapJob, previous?: { id: string; value: number }) {
  const value = job.state === 'succeeded' ? 1 : progressByStep[job.step.key] ?? 0
  return { id: job.id, value: Math.max(value, previous?.id === job.id ? previous.value : 0) }
}

export function isOldMap(region: Region, now = new Date()) {
  const limit = new Date(now)
  limit.setFullYear(limit.getFullYear() - 1)
  return Date.parse(region.builtAt) < limit.getTime()
}

export const mapMonth = (date: string) => {
  const time = new Date(date)
  return `${time.getFullYear()}/${String(time.getMonth() + 1).padStart(2, '0')}`
}

export const mapBytes = (regions: readonly Region[]) => regions.reduce((total, region) => total + region.sizeBytes, 0)
