import { getDocsFromCache } from 'firebase/firestore'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { waitForServerSnapshots } from '../firebase/server-readiness'
import { watchQuery } from '../firebase/subscriptions'
import { isDatabaseClosingError } from '../navigation'
import { synchronizePhotos } from '../photos/cache'
import { photoDownloadReporter, photosRef } from '../photos/data'
import { tripRef } from '../trips/data'
import { planningLegs, planningOptions, planningPlaces, prepareCollections, type PlanningData } from './prepare-data'
import { readPreparation, savePreparation } from './preparation-record'

type PhotoResult = { id: string; count: number; state: 'waiting' | 'ready' | 'failed' }
type PhotoSummary = NonNullable<ReturnType<typeof readPreparation>['photos']>
const emptySummary: PhotoSummary = { data: false, ready: 0, total: 0, failedIds: [] }

async function whileActive<T>(work: Promise<T>, signal: AbortSignal) {
  let stop = () => {}
  const cancelled = new Promise<never>((_, reject) => {
    const abort = () => reject(signal.reason)
    stop = () => signal.removeEventListener('abort', abort)
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
  })
  try { return await Promise.race([work, cancelled]) }
  finally { stop() }
}

const withDeadline = (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(30_000)])

function summarize(data: boolean, rows: PhotoResult[]): PhotoSummary {
  return {
    data,
    ready: rows.reduce((count, row) => count + (row.state === 'ready' ? row.count : 0), 0),
    total: rows.reduce((count, row) => count + row.count, 0),
    failedIds: rows.filter(row => row.state === 'failed').map(row => row.id),
  }
}

export function usePreparePhotos(tripId: string, uid: string, owner: boolean, online: boolean) {
  const [saved] = useState(() => readPreparation(uid, tripId))
  const [planning, setPlanning] = useState<Partial<PlanningData>>({})
  const [rows, setRows] = useState<PhotoResult[]>()
  const [data, setData] = useState(false)
  const [busy, setBusy] = useState(online)
  const [error, setError] = useState('')
  const operation = useRef<AbortController>(null)

  useEffect(() => {
    const { days, places, legs, options } = prepareCollections(tripId)
    const stop = [
      watchQuery(days, days.path, () => {}, () => {}),
      watchQuery(places, places.path, result => setPlanning(prior => ({ ...prior, places: planningPlaces(result) })), () => {}),
      watchQuery(legs, legs.path, result => setPlanning(prior => ({ ...prior, legs: planningLegs(result) })), () => {}),
      watchQuery(options, options.path, result => setPlanning(prior => ({ ...prior, options: planningOptions(result) })), () => {}),
    ]
    return () => stop.forEach(release => release())
  }, [tripId])

  async function run(retry: boolean) {
    if (!navigator.onLine || operation.current) return
    const controller = new AbortController()
    const { signal } = controller
    operation.current = controller
    setBusy(true)
    setError('')
    let next = rows ?? []
    try {
      if (!retry || !rows) {
        const ref = tripRef(tripId)
        const collections = prepareCollections(tripId)
        await waitForServerSnapshots([ref.path, ...Object.values(collections).map(item => item.path)], withDeadline(signal))
        const places = await whileActive(getDocsFromCache(collections.places), withDeadline(signal))
        signal.throwIfAborted()
        setData(true)
        next = places.docs.map(row => ({ id: row.id, count: 0, state: 'waiting' }))
        setRows(next)
      }
      const pending = next.filter(row => row.state === (retry && rows ? 'failed' : 'waiting'))
      function update(row: PhotoResult) {
        if (signal.aborted) return
        next = next.map(item => item.id === row.id ? row : item)
        setRows(next)
      }
      for (const row of pending) {
        signal.throwIfAborted()
        const ref = photosRef(tripId, row.id)
        const timeout = withDeadline(signal)
        let count = row.count
        try {
          update({ ...row, state: 'waiting' })
          const result = await whileActive(synchronizePhotos(ref, {
            online: true, signal: timeout, received: photoDownloadReporter(ref, owner),
            counted: total => { count = total; update({ ...row, count, state: 'waiting' }) },
          }), timeout)
          update({ ...row, count: result.ids.length, state: 'ready' })
        } catch (reason) {
          if (isDatabaseClosingError(reason)) return
          signal.throwIfAborted()
          update({ ...row, count, state: 'failed' })
        }
      }
      signal.throwIfAborted()
      savePreparation(uid, tripId, {
        photos: summarize(true, next),
        completedAt: next.every(row => row.state === 'ready') ? Date.now() : undefined,
      })
    } catch (reason) {
      if (!signal.aborted && !isDatabaseClosingError(reason)) {
        setError('無法確認行程資料，請確認網路後重試。')
      }
    } finally {
      if (operation.current === controller) {
        operation.current = null
        setBusy(false)
      }
    }
  }

  const start = useEffectEvent(() => { void run(false) })
  useEffect(() => {
    if (online) start()
    else setBusy(false)
    return () => { operation.current?.abort(); operation.current = null }
  }, [tripId, online])

  const summary = rows ? summarize(data, rows) : saved.photos ?? emptySummary
  const complete = rows ? data && rows.every(row => row.state === 'ready') : !online && !!saved.completedAt
  return { planning, summary, complete, busy, error, retry: () => void run(!error) }
}
