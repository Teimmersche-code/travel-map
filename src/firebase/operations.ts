import { diagnosticsEnabled, recordFailure } from './diagnostics'
import { reportWriteFailure, writeTarget } from './write-notices'

export function observeResult<T>(operation: '讀取' | '寫入', path: string, result: Promise<T>, label?: string) {
  const target = operation === '寫入' ? writeTarget(path, label) : undefined
  if (!target && !diagnosticsEnabled) return result
  return result.catch(error => {
    recordFailure(operation, path, error)
    if (target) reportWriteFailure(target, error)
    throw error
  })
}
