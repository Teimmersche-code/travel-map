import type { User } from 'firebase/auth'
import { recordEvent } from '../firebase/diagnostics'
import { canCreate } from '../trips/data'
import type { MapGroup } from './map-plan'
import { mapJobClient } from './map-jobs'
import { resolveMapTitles } from './map-names'

export function mapActions(user: User) {
  if (!canCreate(user)) return
  return {
    ...mapJobClient(refresh => user.getIdToken(refresh), {
      report: ({ code, sizeBytes, status }) => recordEvent(`離線地圖 ${code}${status === undefined ? '' : ' · HTTP ' + status}` +
        (sizeBytes === undefined ? '' : ` · ${sizeBytes} bytes`)),
    }),
    titles: (groups: readonly MapGroup[], signal: AbortSignal, online = navigator.onLine) =>
      resolveMapTitles(groups, signal, { online }),
  }
}
