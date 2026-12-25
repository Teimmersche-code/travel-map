import { getDocFromServer, getDocsFromServer, type DocumentReference, type Query } from 'firebase/firestore'
import { observeResult } from '../firebase/operations'
import { offlineHint } from './online'

export async function serverDocuments(target: Query, path: string) {
  if (!navigator.onLine) throw new Error(offlineHint)
  const result = await observeResult('讀取', path, getDocsFromServer(target))
  if (result.metadata.hasPendingWrites) throw new Error('請先等候未同步的變更儲存後再試一次。')
  return result
}

export async function optionalServerDocument(target: DocumentReference) {
  if (!navigator.onLine) throw new Error(offlineHint)
  const result = await observeResult('讀取', target.path, getDocFromServer(target))
  if (result.metadata.hasPendingWrites) throw new Error('請先等候未同步的變更儲存後再試一次。')
  return result
}

export async function serverDocument(target: DocumentReference) {
  const result = await optionalServerDocument(target)
  if (!result.exists()) throw new Error('找不到這個行程。')
  return result
}
