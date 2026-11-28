import { heifExifPayloads, readExifTags } from './photo-exif.ts'

export const photoByteLimit = 900_000
const photoByteTarget = 300_000
const longEdgeLimit = 1280
const exifHeader = [0x45, 0x78, 0x69, 0x66, 0, 0]

function* jpegSegments(bytes: Uint8Array) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('輸出並非有效的 JPEG')
  let offset = 2
  let inScan = false
  while (offset < bytes.length) {
    const start = inScan ? bytes.indexOf(0xff, offset) : offset
    if (start < 0) break
    offset = start
    if (bytes[offset++] !== 0xff) throw new Error('JPEG 區段格式錯誤')
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    const restart = marker >= 0xd0 && marker <= 0xd7
    // In entropy-coded data, stuffed FF bytes and restart markers stay in the scan.
    if (inScan && (marker === 0 || restart)) continue
    if (marker === 0xd9) return
    if (marker === 0x01 || restart) continue
    if (marker === 0 || marker === 0xd8) throw new Error('JPEG 區段格式錯誤')
    const length = bytes[offset] * 256 + bytes[offset + 1]
    if (!(length >= 2 && offset + length <= bytes.length)) throw new Error('JPEG 區段長度錯誤')
    yield { marker, start, payload: offset + 2, end: offset + length }
    inScan = marker === 0xda || (inScan && marker === 0xdc)
    offset += length
  }
  throw new Error('JPEG 缺少影像資料')
}

function* jpegExifPayloads(bytes: Uint8Array) {
  for (const { marker, payload, end } of jpegSegments(bytes)) {
    if (marker === 0xe1 && payload + exifHeader.length <= end &&
      exifHeader.every((value, index) => bytes[payload + index] === value)) {
      yield bytes.subarray(payload + exifHeader.length, end)
    }
  }
}

export function hasExif(bytes: Uint8Array) {
  for (const _payload of jpegExifPayloads(bytes)) return true
  return false
}

export function stripJpegMetadata(bytes: Uint8Array) {
  const removed = Array.from(jpegSegments(bytes)).filter(({ marker }) => marker === 0xe1 || marker === 0xed)
  if (!removed.length) return bytes
  const result = new Uint8Array(bytes.length - removed.reduce((total, { start, end }) => total + end - start, 0))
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

export function describePhotoExif(bytes: Uint8Array) {
  let payloads: Iterable<Uint8Array>
  if (bytes[0] === 0xff && bytes[1] === 0xd8) payloads = jpegExifPayloads(bytes)
  else if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    payloads = heifExifPayloads(bytes)
  } else return '此格式未做 EXIF 診斷'

  const ifd0 = new Set<number>()
  const exifIfd = new Set<number>()
  let present = false
  try {
    for (const payload of payloads) {
      present = true
      const tags = readExifTags(payload)
      for (const tag of tags.ifd0) ifd0.add(tag)
      for (const tag of tags.exifIfd) exifIfd.add(tag)
    }
  } catch {
    return 'EXIF 欄位無法解析'
  }
  if (!present) return '未發現 EXIF'
  const hex = Array.from(ifd0).sort((a, b) => a - b).map(tag => '0x' + tag.toString(16).toUpperCase().padStart(4, '0'))
  const fields = [
    ['GPS IFD (0x8825)', ifd0.has(0x8825)],
    ['DateTime', ifd0.has(0x0132)], ['Make', ifd0.has(0x010f)], ['Model', ifd0.has(0x0110)],
    ['DateTimeOriginal', exifIfd.has(0x9003)], ['DateTimeDigitized', exifIfd.has(0x9004)]
  ] as const
  return 'IFD0 tag ID：' + (hex.join(', ') || '無') + '；' +
    fields.map(([name, exists]) => name + '=' + (exists ? '有' : '無')).join('，')
}

export async function compressPhoto(file: File, record: (message: string) => void) {
  const inputExif = await file.arrayBuffer().then(
    buffer => describePhotoExif(new Uint8Array(buffer)), () => '無法讀取檔案以診斷 EXIF'
  )
  record('輸入檔 EXIF：' + inputExif)
  const source = URL.createObjectURL(file)
  const image = new Image()
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('瀏覽器無法解碼所選照片'))
      image.src = source
    })
    const scale = Math.min(1, longEdgeLimit / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('無法建立照片畫布')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)

    let candidate: { bytes: Uint8Array, quality: number, exif: string } | undefined
    let outputExif = ''
    for (const quality of [0.75, 0.65, 0.55, 0.45, 0.35, 0.25, 0.15]) {
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
        result => result ? resolve(result) : reject(new Error('JPEG 編碼失敗')), 'image/jpeg', quality
      ))
      if (blob.type !== 'image/jpeg') throw new Error('瀏覽器未輸出 JPEG')
      const encoded = new Uint8Array(await blob.arrayBuffer())
      outputExif = describePhotoExif(encoded)
      const bytes = stripJpegMetadata(encoded)
      if (hasExif(bytes)) throw new Error('輸出 JPEG 仍含 EXIF')
      if (bytes.length <= photoByteLimit) candidate ??= { bytes, quality, exif: outputExif }
      if (bytes.length <= photoByteTarget) { candidate = { bytes, quality, exif: outputExif }; break }
    }
    record('Canvas 輸出 JPEG（剝除前）EXIF：' + (candidate?.exif ?? outputExif))
    if (!candidate) throw new Error('降低品質後仍超過 900,000 bytes')
    return { bytes: candidate.bytes, width: canvas.width, height: canvas.height, quality: candidate.quality }
  } finally {
    URL.revokeObjectURL(source)
  }
}
