import type { Region, Trip } from '../model/index.ts'
import { hasUpdate } from './catalog.ts'
import type { PreparationRecord } from './preparation-record.ts'

export function offlineTripReminder(
  trip: Pick<Trip, 'status' | 'startDate' | 'offlineRegions'>, today: string, owner: boolean,
  preparation: PreparationRecord, installed: ReadonlyMap<string, Region> | null | undefined, host?: readonly Region[],
) {
  if (installed === undefined || trip.status !== 'active' || !trip.startDate) return
  const daysUntilDeparture = (Date.parse(trip.startDate) - Date.parse(today)) / 86_400_000
  if (!(daysUntilDeparture >= 0 && daysUntilDeparture <= 35)) return

  const { offlineRegions } = trip
  if (!preparation.completedAt || (owner && (preparation.missingMaps ?? 0) > 0) ||
      offlineRegions.some(region => !installed?.has(region.file) &&
        (!host || host.some(remote => remote.file === region.file)))) return '還沒準備離線'
  if (host?.some(remote => {
    const saved = installed?.get(remote.file)
    return saved && offlineRegions.some(region => region.file === remote.file) && hasUpdate(remote, saved)
  })) return '地圖有新版本'
}
