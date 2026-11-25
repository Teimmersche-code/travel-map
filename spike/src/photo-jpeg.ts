export const photoByteLimit = 900_000
const photoByteTarget = 300_000
const longEdgeLimit = 1280

export function hasExif(bytes: Uint8Array) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('輸出並非有效的 JPEG')
  let offset = 2
  while (offset < bytes.length) {
    if (bytes[offset++] !== 0xff) throw new Error('JPEG 區段格式錯誤')
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (marker === 0xda || marker === 0xd9) return false
    const length = bytes[offset] * 256 + bytes[offset + 1]
    if (!(length >= 2 && offset + length <= bytes.length)) throw new Error('JPEG 區段長度錯誤')
    if (marker === 0xe1 && length >= 8 && [69, 120, 105, 102, 0, 0].every(
      (value, index) => bytes[offset + 2 + index] === value
    )) return true
    offset += length
  }
  throw new Error('JPEG 缺少影像資料')
}

export async function compressPhoto(file: File) {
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

    let candidate: { blob: Blob, quality: number } | undefined
    for (const quality of [0.75, 0.65, 0.55, 0.45, 0.35, 0.25, 0.15]) {
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
        result => result ? resolve(result) : reject(new Error('JPEG 編碼失敗')), 'image/jpeg', quality
      ))
      if (blob.type !== 'image/jpeg') throw new Error('瀏覽器未輸出 JPEG')
      if (blob.size <= photoByteLimit) candidate ??= { blob, quality }
      if (blob.size <= photoByteTarget) { candidate = { blob, quality }; break }
    }
    if (!candidate) throw new Error('降低品質後仍超過 900,000 bytes')
    const bytes = new Uint8Array(await candidate.blob.arrayBuffer())
    if (hasExif(bytes)) throw new Error('輸出 JPEG 仍含 EXIF')
    return { bytes, width: canvas.width, height: canvas.height, quality: candidate.quality }
  } finally {
    URL.revokeObjectURL(source)
  }
}
