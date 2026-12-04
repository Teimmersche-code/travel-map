export const photoLimit = 5
export const photoByteLimit = 900_000
const photoByteTarget = 300_000
const longEdgeLimit = 1280
const jpegQualities = [0.75, 0.65, 0.55, 0.45, 0.35, 0.25, 0.15]

export type ProcessedPhoto = { data: Uint8Array<ArrayBuffer>; width: number; height: number }

// Adapted from the iPhone-verified JPEG scanner in spike/src/photo-jpeg.ts.
function* jpegSegments(bytes: Uint8Array) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('輸出並非有效的 JPEG')
  let offset = 2
  let inScan = false
  let sawScan = false
  while (offset < bytes.length) {
    const start = inScan ? bytes.indexOf(0xff, offset) : offset
    if (start < 0) break
    offset = start
    if (bytes[offset++] !== 0xff) throw new Error('JPEG 區段格式錯誤')
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    const restart = marker >= 0xd0 && marker <= 0xd7
    // Stuffed FF bytes and restart markers are part of the compressed scan.
    if (inScan && (marker === 0 || restart)) continue
    if (marker === 0xd9) {
      if (sawScan && offset === bytes.length) return
      break
    }
    if (marker === 0x01) continue
    if (marker === 0 || marker === 0xd8 || restart) throw new Error('JPEG 區段格式錯誤')
    const length = bytes[offset] * 256 + bytes[offset + 1]
    const end = offset + length
    if (!(length >= 2 && end <= bytes.length)) throw new Error('JPEG 區段長度錯誤')
    yield { marker, start, end }
    sawScan ||= marker === 0xda
    inScan = marker === 0xda || (inScan && marker === 0xdc)
    offset = end
  }
  throw new Error('JPEG 影像資料格式錯誤')
}

const isPrivateMetadata = ({ marker }: { marker: number }) => marker === 0xe1 || marker === 0xed

export function hasPhotoMetadata(bytes: Uint8Array) {
  return Array.from(jpegSegments(bytes)).some(isPrivateMetadata)
}

export function stripPhotoMetadata(bytes: Uint8Array<ArrayBuffer>) {
  const removed = Array.from(jpegSegments(bytes)).filter(isPrivateMetadata)
  if (!removed.length) return bytes
  const result = new Uint8Array(bytes.length - removed.reduce((size, { start, end }) => size + end - start, 0))
  let from = 0
  let to = 0
  for (const { start, end } of removed) {
    result.set(bytes.subarray(from, start), to)
    to += start - from
    from = end
  }
  result.set(bytes.subarray(from), to)
  return result
}

export function photoDimensions(width: number, height: number) {
  const scale = Math.min(1, longEdgeLimit / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

export async function encodePhoto(encode: (quality: number) => Promise<Uint8Array<ArrayBuffer>>) {
  let bestWithinLimit: Uint8Array<ArrayBuffer> | undefined
  for (const quality of jpegQualities) {
    const data = stripPhotoMetadata(await encode(quality))
    if (hasPhotoMetadata(data)) throw new Error('無法去除照片的 APP1／APP13 中繼資料')
    if (data.length <= photoByteTarget) return data
    if (data.length <= photoByteLimit) bestWithinLimit ??= data
  }
  if (bestWithinLimit) return bestWithinLimit
  throw new Error('照片壓縮後仍超過 900,000 bytes')
}

async function decodePhoto(file: Blob) {
  try {
    const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
    return { image, width: image.width, height: image.height, release: () => image.close() }
  } catch {
    // Safari can decode HEIC through an image element even if ImageBitmap fails.
    const url = URL.createObjectURL(file)
    const image = new Image()
    try {
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = () => reject(new Error('無法讀取這個圖片格式'))
        image.src = url
      })
      return { image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url) }
    } catch (error) {
      URL.revokeObjectURL(url)
      throw error
    }
  }
}

export async function canDecodePhoto(data: Uint8Array<ArrayBuffer>) {
  try {
    const decoded = await decodePhoto(new Blob([data], { type: 'image/jpeg' }))
    decoded.release()
    return true
  } catch {
    return false
  }
}

export async function processPhoto(file: Blob): Promise<ProcessedPhoto> {
  const decoded = await decodePhoto(file)
  const { width, height } = photoDimensions(decoded.width, decoded.height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  try {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('無法建立照片畫布')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, width, height)
    context.drawImage(decoded.image, 0, 0, width, height)
  } finally {
    decoded.release()
  }
  const data = await encodePhoto(async quality => {
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (blob?.type !== 'image/jpeg') throw new Error('JPEG 編碼失敗')
    return new Uint8Array(await blob.arrayBuffer())
  })
  return { data, width, height }
}
