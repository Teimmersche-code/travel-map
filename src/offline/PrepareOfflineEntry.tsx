import type { User } from 'firebase/auth'
import { useEffect, useState } from 'react'
import type { Region } from '../model'
import type { TripEntry } from '../trips/data'
import { loadManifest, type Manifest } from './catalog'
import { mapActions } from './map-actions'
import { activeMapJob, failedMapBounds, jobForTrip, type JobStatus } from './map-jobs'
import { planOfflineMaps } from './map-plan'
import { cachedPlanning, type PlanningData } from './prepare-data'
import { failedTripBuild, settingsReminder, tripMapRows } from './prepare-state'
import { readPreparation } from './preparation-record'
import { normalizeRegions } from './regions'
import { installedRegions } from './storage'

export function PrepareOfflineEntry({ trip, user, open }: { trip: TripEntry; user: User; open: () => void }) {
  const owned = trip.ownerUid === user.uid
  const canPlan = owned && trip.status === 'active'
  const [check, setCheck] = useState<{
    host: Manifest; installed?: Region[]; planning?: PlanningData; job?: JobStatus; online: boolean;
  }>()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const online = navigator.onLine
    const client = online && canPlan ? mapActions(user) : undefined
    setCheck(undefined)
    void Promise.all([
      loadManifest(signal),
      installedRegions(signal).catch(() => undefined),
      canPlan ? cachedPlanning(trip.id).catch(() => undefined) : undefined,
      client?.status(signal).catch(() => undefined),
    ]).then(([host, installed, planning, job]) => {
      if (!signal.aborted) setCheck({ host, installed, planning, job, online })
    }).catch(() => {})
    return () => controller.abort()
  }, [trip.id, user, canPlan])

  const current = normalizeRegions(trip.offlineRegions)
  let reminder
  if (check && current) {
    const { host, installed, planning, job, online } = check
    const plan = canPlan && planning && host.fetchedAt !== null
      ? planOfflineMaps(planning.places, current, host.regions, planning.legs, planning.options, failedMapBounds()) : undefined
    const match = !!job && jobForTrip(job, current, plan?.missing ?? []) === 'trip'
    const savedMissing = canPlan && !online ? readPreparation(user.uid, trip.id).missingMaps ?? 0 : 0
    const missing = plan && (online || planning?.places.length) ? plan.groups.length + plan.selected.length : savedMissing
    const rows = installed ? tripMapRows(current, host, installed) : []
    reminder = settingsReminder({
      failed: !!job && !!failedTripBuild(job, current, host, plan?.groups.flatMap(group => group.places) ?? []),
      building: match && activeMapJob(job.state), missing,
      download: rows.filter(row => !row.saved && !row.removed).length, update: rows.filter(row => row.update).length,
    })
  }

  return <button className="settings-row prepare-settings-row" onClick={open}>
    <span>準備離線</span>
    <small className={reminder?.danger ? 'danger-text' : undefined}>{reminder?.label}</small>
    <span aria-hidden="true" className="prepare-chevron">›</span>
  </button>
}
