import { formatMB } from './catalog.ts'

export type DownloadFailure = { kind: 'interrupted' | 'removed' | 'quota' | 'host' } | { kind: 'space'; neededBytes: number }

export function downloadFailure({ status, online, received = 0, neededBytes, aborted, mismatch, fetchFailed }: {
  status?: number; online: boolean; received?: number; neededBytes?: number; aborted?: boolean; mismatch?: boolean; fetchFailed?: boolean;
}): DownloadFailure {
  if (neededBytes !== undefined) return { kind: 'space', neededBytes }
  if (status === 404) return { kind: 'removed' }
  if (status === 509) return { kind: 'quota' }
  if (!online || aborted || received > 0 || mismatch) return { kind: 'interrupted' }
  return { kind: status !== undefined || fetchFailed ? 'host' : 'interrupted' }
}

export function downloadFailureMessage(failure: DownloadFailure, companion = false) {
  const notice = companion ? '。請告知行程擁有者' : ''
  switch (failure.kind) {
    case 'interrupted': return '下載中斷，有網路時按繼續下載'
    case 'removed': return '這張地圖已從主機刪除'
    case 'quota': return '本月下載額度已用完，下個月初恢復' + notice
    case 'host': return '地圖主機暫時無法下載，請稍後再試。若一直失敗，可能是本月額度已用完，下個月初恢復' + notice
    case 'space': return `裝置空間不足，還需要約 ${formatMB(failure.neededBytes)}`
  }
}
