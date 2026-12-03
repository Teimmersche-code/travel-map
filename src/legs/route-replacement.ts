import type { LegOption } from '../model/index.ts'
import { routeMetrics } from './route-view.ts'

type Metrics = Pick<LegOption, 'durationMin' | 'distanceM'>
export type ReplacementChoice = 'keep' | 'query'

export function replacementPrompt(saved: Metrics & Pick<LegOption, 'timeSource'>, result: Metrics) {
  if (saved.timeSource === 'transitous') return undefined
  const label = (action: string, metrics: Metrics) => {
    const values = routeMetrics(metrics.durationMin, metrics.distanceM)
    return values ? `${action}（${values}）` : action
  }
  return {
    keep: label(saved.timeSource === 'google' ? '保留 Google 數值' : '保留手動數值', saved),
    query: label('改用查詢結果', result),
  }
}

export function replacementMetrics({ durationMin, distanceM }: Metrics, choice: ReplacementChoice) {
  // Omitting these fields also preserves edits synced since the query started.
  return choice === 'keep' ? {} : { durationMin, distanceM, timeSource: 'transitous' as const }
}
