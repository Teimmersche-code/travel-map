import { beginOperation } from '../app-update'
import { diagnosticsEnabled, recordFailure } from './diagnostics'
import { reportWriteFailure, writeTarget } from './write-notices'
import { isDatabaseClosingError } from '../navigation'

export function observeResult<T>(operation: '讀取' | '寫入', path: string, result: Promise<T>, label?: string) {
  const target = operation === '寫入' ? writeTarget(path, label) : undefined
  const finish = operation === '寫入' ? beginOperation() : undefined
  if (!target && !diagnosticsEnabled) return finish ? result.finally(finish) : result
  return result.catch(error => {
    if (!isDatabaseClosingError(error)) {
      recordFailure(operation, path, error)
      if (target) reportWriteFailure(target, error)
    }
    throw error
  }).finally(finish)
}
