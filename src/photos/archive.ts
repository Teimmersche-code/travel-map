import { strFromU8, unzipSync } from 'fflate'
import { hasPhotoMetadata, photoByteLimit, photoLimit } from './process.ts'

export const photoArchiveFormat = 'travel-map-photos'
export const invalidPhotoArchive = '這不是本 App 產生的照片 zip'
export type ArchivePhoto = {
  file: string; photoId: string; placeId: string; placeName: string;
  caption: string; order: number; width: number; height: number; bytes: number;
}
export type PhotoManifest = {
  format: typeof photoArchiveFormat; version: 1; tripId: string; tripName: string; exportedAt: string; photos: ArchivePhoto[];
}
export type PhotoToRestore = { entry: ArchivePhoto; data: Uint8Array<ArrayBuffer> }
export type SkippedPhoto = { entry: ArchivePhoto; reason: string }
export type PhotoArchive = { name: string; manifest: PhotoManifest; images: Readonly<Record<string, Uint8Array>> }

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 &&
  value !== '.' && value !== '..' && !/[\\/\u0000-\u001f]/.test(value) && !/^__.*__$/.test(value) &&
  new TextEncoder().encode(value).length <= 1500
const positiveInt = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0
export const photoArchivePath = (placeId: string, photoId: string) => `photos/${placeId}/${photoId}.jpg`

const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  for (let bit = 0; bit < 8; bit++) byte = (byte >>> 1) ^ ((byte & 1) ? 0xedb88320 : 0)
  return byte
})

function checkArchiveFiles(zip: Uint8Array, files: Readonly<Record<string, Uint8Array>>) {
  // fflate extracts entries without checking CRC. Validate against the central directory.
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  let end = zip.length - 22
  while (end >= 0 && zip.length - end <= 65_557 &&
    (view.getUint32(end, true) !== 0x06054b50 || end + 22 + view.getUint16(end + 20, true) !== zip.length)) end--
  if (end < 0 || zip.length - end > 65_557) throw new Error(invalidPhotoArchive)
  let offset = view.getUint32(end + 16, true)
  const entries = view.getUint16(end + 10, true)
  const checked = new Set<string>()
  for (let index = 0; index < entries; index++) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) throw new Error(invalidPhotoArchive)
    const nameLength = view.getUint16(offset + 28, true)
    const name = strFromU8(zip.subarray(offset + 46, offset + 46 + nameLength))
    if (Object.hasOwn(files, name)) {
      const bytes = files[name]
      let crc = 0xffffffff
      for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8)
      if (checked.has(name) || bytes.length !== view.getUint32(offset + 24, true) ||
        ((crc ^ 0xffffffff) >>> 0) !== view.getUint32(offset + 16, true)) throw new Error(invalidPhotoArchive)
      checked.add(name)
    }
    offset += 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true)
  }
  if (offset !== end || checked.size !== Object.keys(files).length) throw new Error(invalidPhotoArchive)
}

export function parsePhotoManifest(value: unknown): PhotoManifest {
  if (!isRecord(value) || value.format !== photoArchiveFormat || value.version !== 1 ||
    !isId(value.tripId) || typeof value.tripName !== 'string' || typeof value.exportedAt !== 'string' ||
    !Number.isFinite(Date.parse(value.exportedAt)) || !Array.isArray(value.photos)) throw new Error(invalidPhotoArchive)
  const files = new Set<string>()
  for (const photo of value.photos) {
    if (!isRecord(photo) || !isId(photo.placeId) || !isId(photo.photoId) ||
      photo.file !== photoArchivePath(photo.placeId, photo.photoId) || files.has(photo.file) ||
      typeof photo.placeName !== 'string' || typeof photo.caption !== 'string' || photo.caption.length > 500 ||
      typeof photo.order !== 'number' || !Number.isSafeInteger(photo.order) || photo.order < 0 ||
      !positiveInt(photo.width) || !positiveInt(photo.height) || !positiveInt(photo.bytes)) throw new Error(invalidPhotoArchive)
    files.add(photo.file)
  }
  return value as PhotoManifest
}

export function readPhotoManifest(zip: Uint8Array) {
  try {
    const files = unzipSync(zip, { filter: file => file.name === 'manifest.json' && file.originalSize <= 32 * 1024 ** 2 })
    checkArchiveFiles(zip, files)
    return parsePhotoManifest(JSON.parse(strFromU8(files['manifest.json'])))
  } catch {
    throw new Error(invalidPhotoArchive)
  }
}

export function readArchiveImages(zip: Uint8Array, manifest: PhotoManifest) {
  const names = new Set(manifest.photos.map(entry => entry.file))
  try {
    const files = unzipSync(zip, { filter: file => names.has(file.name) && file.originalSize <= photoByteLimit })
    checkArchiveFiles(zip, files)
    return files
  } catch {
    throw new Error(invalidPhotoArchive)
  }
}

export async function readPhotoArchives(files: readonly Pick<File, 'name' | 'arrayBuffer'>[]) {
  const archives: PhotoArchive[] = []
  for (const file of files) {
    try {
      const zip = new Uint8Array(await file.arrayBuffer())
      const manifest = readPhotoManifest(zip)
      archives.push({ name: file.name, manifest, images: readArchiveImages(zip, manifest) })
    } catch {
      throw new Error(`「${file.name}」${invalidPhotoArchive}`)
    }
  }
  return archives
}

const compareText = (a: string, b: string) => a === b ? 0 : a < b ? -1 : 1

function compareArchives(a: PhotoArchive, b: PhotoArchive) {
  const order = Date.parse(a.manifest.exportedAt) - Date.parse(b.manifest.exportedAt)
    || compareText(a.name, b.name)
    || compareText(JSON.stringify(a.manifest), JSON.stringify(b.manifest))
  if (order) return order
  // Files with matching names and manifests can still hold different JPEGs.
  for (const { file } of a.manifest.photos) {
    const left = a.images[file]
    const right = b.images[file]
    if (!left || !right) {
      if (left !== right) return left ? 1 : -1
      continue
    }
    if (left.length !== right.length) return left.length - right.length
    for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return left[i] - right[i]
  }
  return 0
}

export async function selectArchivePhotos(archives: readonly PhotoArchive[], places: ReadonlySet<string>,
  canDecode: (data: Uint8Array<ArrayBuffer>) => Promise<boolean>) {
  const photos = new Map<string, PhotoToRestore[]>()
  const skipped: SkippedPhoto[] = []
  const seen = new Set<string>()
  // Use the first valid copy in backup order, regardless of file picker order.
  for (const { manifest, images } of archives.slice().sort(compareArchives)) {
    for (const entry of manifest.photos.slice().sort((a, b) => a.order - b.order)) {
      if (seen.has(entry.file)) continue
      if (!places.has(entry.placeId)) { skipped.push({ entry, reason: '地點不存在' }); continue }
      const data = images[entry.file]?.slice()
      let valid = false
      try {
        valid = !!data && data.length === entry.bytes && data.length <= photoByteLimit &&
          !hasPhotoMetadata(data) && await canDecode(data)
      } catch { /* An invalid JPEG is skipped with the other rejected files. */ }
      if (!valid || !data) { skipped.push({ entry, reason: 'JPEG 格式、大小或中繼資料不符' }); continue }
      if (entry.order >= photoLimit) {
        skipped.push({ entry, reason: '同一地點最多 5 張照片，順序須為 0～4' })
        continue
      }
      seen.add(entry.file)
      const group = photos.get(entry.placeId) ?? []
      group.push({ entry, data })
      photos.set(entry.placeId, group)
    }
  }
  for (const group of photos.values()) {
    group.sort((a, b) => a.entry.order - b.entry.order || compareText(a.entry.photoId, b.entry.photoId))
  }
  return { photos, skipped }
}

export function planPlacePhotoRestore(photos: readonly PhotoToRestore[], existingIds: ReadonlySet<string>) {
  const missing = photos.filter(photo => !existingIds.has(photo.entry.photoId))
  const room = Math.max(0, photoLimit - existingIds.size)
  const accepted = missing.slice(0, room)
  return {
    accepted,
    skipped: missing.slice(room).map(({ entry }) => ({ entry, reason: '同一地點最多 5 張照片' })),
    bytes: accepted.reduce((sum, photo) => sum + photo.data.length, 0),
  }
}
