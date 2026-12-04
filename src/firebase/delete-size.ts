import { Bytes, DocumentReference, GeoPoint, Timestamp, VectorValue } from 'firebase/firestore'

export const placeDeleteByteLimit = 8_000_000

export class PlaceTooLargeToDelete extends Error {
  readonly estimatedBytes: number

  constructor(estimatedBytes: number) {
    super(`Estimated place deletion size exceeds ${placeDeleteByteLimit} bytes`)
    this.name = 'PlaceTooLargeToDelete'
    this.estimatedBytes = estimatedBytes
  }
}

const encoder = new TextEncoder()
const stringSize = (value: string) => encoder.encode(value).byteLength + 1

// https://firebase.google.com/docs/firestore/storage-size
function documentNameSize(path: string) {
  return path.split('/').reduce((size, id) => size + stringSize(id), 16)
}

function fieldsSize(fields: Record<string, unknown>) {
  return Object.entries(fields).reduce((size, [key, value]) => size + stringSize(key) + fieldSize(value), 32)
}

function fieldSize(value: unknown): number {
  if (value === null || typeof value === 'boolean') return 1
  if (typeof value === 'string') return stringSize(value)
  if (typeof value === 'number' || value instanceof Timestamp || value instanceof Date) return 8
  if (value instanceof Bytes) return value.toUint8Array().byteLength
  if (value instanceof GeoPoint) return 16
  if (value instanceof DocumentReference) return documentNameSize(value.path)
  if (value instanceof VectorValue) return 8 * value.toArray().length
  if (Array.isArray(value)) return value.reduce((size, item) => size + fieldSize(item), 0)
  if (typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    return fieldsSize(value as Record<string, unknown>)
  }
  throw new TypeError('Unsupported Firestore field value in place deletion estimate')
}

export function estimateDeletionBytes(documents: readonly { path: string; data: Record<string, unknown> }[]) {
  return documents.reduce((size, { path, data }) => size + documentNameSize(path) + fieldsSize(data), 0)
}
