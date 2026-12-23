import type { Region } from '../model/index.ts'
import { formatDate } from '../ui/date-label.ts'
import { workerUrl } from '../worker-url.ts'
import { requireFreshManifest } from './catalog.ts'
import { coversPlace, type Bounds, type MapPlace } from './map-plan.ts'
import { mapFileName } from './regions.ts'

export type BuildMap = { name: string; label: string; bbox: Bounds }
export type MapRequest = { kind: 'build'; maps: BuildMap[] } | { kind: 'delete'; names: string[] }
type JobState = 'queued' | 'running' | 'succeeded' | 'failed'
type JobError = { code: string; name?: string; sizeBytes?: number; resetsAt?: string }
export type MapJob = {
  id: string; kind: MapRequest['kind']; maps: (Omit<BuildMap, 'bbox'> & { bbox?: Bounds })[];
  state: JobState; requestedAt: string; finishedAt: string | null;
  step: { key: string; index: number; count: number }; error: JobError | null;
}
export type JobStatus = { job: MapJob | null; state: JobState | null }
type SubmitResult = JobStatus & { outcome: 'accepted' | 'busy' | 'uncertain' }

export const activeMapJob = (state: JobStatus['state']) => state === 'queued' || state === 'running'

export function jobForTrip({ job, state }: JobStatus, trip: readonly Region[], missing: readonly MapPlace[]) {
  if (job?.kind !== 'build') return activeMapJob(state) ? 'processing' : 'none'
  const names = new Set(trip.map(region => mapFileName(region.file)))
  const matches = job.maps.some(({ name, bbox }) => names.has(name) || (bbox && missing.some(place => coversPlace(bbox, place))))
  return matches ? 'trip' : 'other'
}

export function mapJobMessage(error: JobError, status?: number, rebuilding = false) {
  switch (error.code) {
    case 'minutes_exhausted': {
      const reset = new Date(error.resetsAt ?? '')
      if (Number.isFinite(reset.getTime())) return `本月打包時間已用完，${formatDate(reset)}恢復`
      break
    }
    case 'token_invalid':
    case 'not_configured': return '打包服務的鑰匙失效，請依操作手冊更換'
    case 'too_large': return rebuilding ? '新版地圖太大，無法取代；舊地圖仍可使用' : '地圖太大，重試會分成兩張'
    case 'network':
    case 'timeout': return '暫時連不上打包服務，請稍後重試'
  }
  if (status === 503) return '暫時連不上打包服務，請稍後重試'
  return rebuilding ? '重新打包失敗，舊地圖仍可使用' : '打包失敗，請稍後重試'
}

const errorCodes = new Set(['minutes_exhausted', 'token_invalid', 'not_configured', 'too_large', 'network', 'timeout',
  'invalid_token', 'forbidden', 'invalid_request', 'failed', 'name_conflict', 'github_unavailable', 'auth_unavailable', 'method_denied'])
type Diagnostic = { code: string; sizeBytes?: number; status?: number }

function diagnostic(error: JobError, status?: number): Diagnostic {
  const size = error.sizeBytes
  return { code: errorCodes.has(error.code) ? error.code : 'unknown', status,
    ...(Number.isSafeInteger(size) && size! > 0 && { sizeBytes: size }) }
}

export function retryLabel(bbox: Bounds, job: MapJob | null) {
  if (job?.kind !== 'build' || job.state !== 'failed') return
  return job.maps.find(map => map.bbox?.every((value, index) => value === bbox[index]))?.label
}

const failedBoundsKey = 'travel-map/map-size-failures/'

export function failedMapBounds() {
  const entries: Bounds[] = []
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index)
      if (!key?.startsWith(failedBoundsKey)) continue
      const bounds = key.slice(failedBoundsKey.length).split(',').map(Number)
      if (bounds.length === 4 && bounds.every(Number.isFinite)) entries.push(bounds as Bounds)
    }
  } catch { /* Storage is optional. */ }
  return entries
}

export function rememberTooLarge(job: MapJob | null, host: readonly Region[]) {
  if (job?.kind !== 'build' || job.state !== 'failed' || job.error?.code !== 'too_large') return
  const failed = job.maps.find(map => map.name === job.error?.name)
  if (!failed?.bbox || host.some(region => mapFileName(region.file) === failed.name)) return
  try { localStorage.setItem(failedBoundsKey + failed.bbox.join(','), '1') } catch { /* Continue with in-memory bounds. */ }
  return failed.bbox
}

type Token = (refresh?: boolean) => Promise<string>

export function mapJobClient(getToken: Token, {
  request = fetch, loadFresh = requireFreshManifest, report = (_: Diagnostic) => {}, timeoutMs = 15_000,
} = {}) {
  async function send(input: MapRequest | undefined, signal?: AbortSignal) {
    const headers = new Headers()
    if (input) headers.set('Content-Type', 'application/json')
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted()
      let token: string
      try { token = await getToken(attempt > 0) }
      catch (error) {
        signal?.throwIfAborted()
        if ((error as { code?: string } | null)?.code === 'auth/network-request-failed') {
          return { status: 0, body: { error: 'network' }, unsent: true }
        }
        return { status: 401, body: { error: 'invalid_token' } }
      }
      headers.set('Authorization', `Bearer ${token}`)
      signal?.throwIfAborted()
      const timeout = AbortSignal.timeout(timeoutMs)
      const requestSignal = signal ? AbortSignal.any([timeout, signal]) : timeout
      let response: Response
      let body
      try {
        response = await request(`${workerUrl}/maps/${input ? 'jobs' : 'job'}`, {
          method: input ? 'POST' : 'GET', headers: new Headers(headers), body: input && JSON.stringify(input), signal: requestSignal,
        })
        body = await response.json().catch(error => {
          if (response.ok || !(error instanceof SyntaxError)) throw error
          return null
        })
        requestSignal.throwIfAborted()
      } catch (error) {
        signal?.throwIfAborted()
        const code = timeout.aborted || (error instanceof Error && error.name === 'TimeoutError') ? 'timeout' : 'network'
        return { status: 0, body: { error: code } }
      }
      if (attempt === 0 && response.status === 401 && body?.error === 'invalid_token') continue
      return { status: response.status, body }
    }
  }

  function observed(job: MapJob | null): JobStatus {
    if (job?.error) report(diagnostic(job.error))
    return { job, state: job?.state ?? null }
  }

  function failure(status: number, body: { error?: unknown }, rebuilding = false) {
    const error = { code: typeof body?.error === 'string' ? body.error : 'unknown' }
    report(diagnostic(error, status))
    return new Error(mapJobMessage(error, status, rebuilding))
  }

  async function status(signal?: AbortSignal) {
    const result = await send(undefined, signal)
    if (result.status === 200) {
      const { job, state } = result.body as JobStatus
      return { ...observed(job), state }
    }
    throw failure(result.status, result.body)
  }

  return {
    status,
    async submit(prepare: (host: Region[]) => MapRequest | null | Promise<MapRequest | null>, signal?: AbortSignal): Promise<SubmitResult | null> {
      const host = await loadFresh(signal)
      signal?.throwIfAborted()
      const input = await prepare(host)
      if (!input) return null
      const result = await send(input, signal)
      if (result.status === 202) return { outcome: 'accepted', ...observed(result.body) }
      if (result.status === 409 && result.body?.error === 'busy') {
        return { outcome: 'busy', ...observed(result.body.job), state: result.body.state }
      }
      const rebuilding = input.kind === 'build' && input.maps.every(map => host.some(region => region.name === map.name))
      const error = failure(result.status, result.body, rebuilding)
      if (result.status !== 0 || result.unsent) throw error
      const latest = await status(signal).catch(() => { signal?.throwIfAborted(); throw error })
      return { outcome: 'uncertain', ...latest }
    },
  }
}

export function watchMapJob(read: (signal: AbortSignal) => Promise<JobStatus>,
  update: (result: JobStatus | Error) => void, { visibility = document, interval = 30_000, initial }: {
    visibility?: Document; interval?: number; initial?: JobStatus;
  } = {}) {
  let current: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let active = activeMapJob(initial?.state ?? null)

  function pause() {
    clearTimeout(timer)
    current?.abort()
    current = undefined
  }

  async function check() {
    pause()
    if (visibility.visibilityState !== 'visible') return
    const controller = new AbortController()
    current = controller
    try {
      const result = await read(controller.signal)
      if (!controller.signal.aborted) { active = activeMapJob(result.state); update(result) }
    } catch (error) {
      if (!controller.signal.aborted) update(error instanceof Error ? error : new Error(mapJobMessage({ code: 'unknown' })))
    } finally {
      if (current === controller) {
        current = undefined
        if (active && visibility.visibilityState === 'visible') timer = setTimeout(check, interval)
      }
    }
  }

  visibility.addEventListener('visibilitychange', check)
  if (!initial) void check()
  else if (active && visibility.visibilityState === 'visible') timer = setTimeout(check, interval)
  return () => { visibility.removeEventListener('visibilitychange', check); pause() }
}
