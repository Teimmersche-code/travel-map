export type ExifTags = { ifd0: number[], exifIfd: number[] }

export function readExifTags(tiff: Uint8Array): ExifTags {
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
  const order = view.getUint16(0)
  const littleEndian = order === 0x4949
  const short = (offset: number) => view.getUint16(offset, littleEndian)
  const long = (offset: number) => view.getUint32(offset, littleEndian)
  if ((!littleEndian && order !== 0x4d4d) || short(2) !== 42) throw new Error('Invalid Exif TIFF header')

  function readIfd(offset: number, visit: (tag: number, entry: number) => void) {
    if (offset < 8) throw new Error('Invalid Exif IFD offset')
    const count = short(offset)
    if (offset + 2 + count * 12 > tiff.length) throw new Error('Truncated Exif IFD')
    for (let index = 0; index < count; index++) {
      const entry = offset + 2 + index * 12
      visit(short(entry), entry)
    }
  }

  const ifd0: number[] = []
  const exifIfd: number[] = []
  let exifOffset = 0
  readIfd(long(4), (tag, entry) => {
    ifd0.push(tag)
    if (tag === 0x8769 && short(entry + 2) === 4 && long(entry + 4) === 1) exifOffset = long(entry + 8)
  })
  if (exifOffset) readIfd(exifOffset, tag => exifIfd.push(tag))
  return { ifd0, exifIfd }
}

type Box = { type: string, start: number, end: number }

function* boxes(view: DataView, offset: number, limit: number): Generator<Box> {
  while (offset < limit) {
    if (offset + 8 > limit) throw new Error('Truncated HEIF box')
    let size = view.getUint32(offset)
    const type = String.fromCharCode(...Array.from({ length: 4 }, (_, index) => view.getUint8(offset + 4 + index)))
    const header = size === 1 ? 16 : 8
    if (size === 1) size = Number(view.getBigUint64(offset + 8))
    else if (size === 0) size = limit - offset
    const end = offset + size
    if (size < header || end > limit) throw new Error('Invalid HEIF box size')
    yield { type, start: offset + header, end }
    offset = end
  }
}

export function* heifExifPayloads(bytes: Uint8Array): Generator<Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const meta = Array.from(boxes(view, 0, bytes.length)).find(box => box.type === 'meta')
  if (!meta) throw new Error('Missing HEIF metadata box')
  const children = Array.from(boxes(view, meta.start + 4, meta.end))
  const info = children.find(box => box.type === 'iinf')
  if (!info) return
  const countWidth = view.getUint8(info.start) === 0 ? 2 : 4
  const ids = new Set<number>()
  for (const entry of boxes(view, info.start + 4 + countWidth, info.end)) {
    if (entry.type !== 'infe') continue
    const version = view.getUint8(entry.start)
    if (version !== 2 && version !== 3) continue
    const idWidth = version === 2 ? 2 : 4
    if (entry.start + 10 + idWidth > entry.end) throw new Error('Truncated HEIF item info')
    const isExif = view.getUint32(entry.start + 6 + idWidth) === 0x45786966
    if (isExif) ids.add(idWidth === 2 ? view.getUint16(entry.start + 4) : view.getUint32(entry.start + 4))
  }
  if (!ids.size) return

  const locations = children.find(box => box.type === 'iloc')
  if (!locations) throw new Error('Missing HEIF item locations')
  let cursor = locations.start
  function read(width: number) {
    if (width > 8 || cursor + width > locations!.end) throw new Error('Invalid HEIF item location')
    let value = 0
    for (let index = 0; index < width; index++) value = value * 256 + view.getUint8(cursor++)
    if (!Number.isSafeInteger(value)) throw new Error('Invalid HEIF item offset')
    return value
  }
  const version = read(1)
  if (version > 2) throw new Error('Unsupported HEIF item location version')
  read(3) // Full-box flags.
  const offsetAndLength = read(1)
  const baseAndIndex = read(1)
  const countWidthForLocations = version === 2 ? 4 : 2
  const count = read(countWidthForLocations)
  const itemData = children.find(box => box.type === 'idat')
  for (let index = 0; index < count; index++) {
    const id = read(countWidthForLocations)
    const method = version === 0 ? 0 : read(2) & 15
    const dataReference = read(2)
    const base = read(baseAndIndex >> 4)
    const extentCount = read(2)
    const exifItem = ids.delete(id)
    if (exifItem && (dataReference || method > 1 || (method === 1 && !itemData))) {
      throw new Error('Unsupported HEIF Exif item location')
    }
    const ranges: Uint8Array[] = []
    let size = 0
    for (let extent = 0; extent < extentCount; extent++) {
      if (version !== 0) read(baseAndIndex & 15)
      const offset = read(offsetAndLength >> 4)
      const length = read(offsetAndLength & 15)
      if (!exifItem) continue
      const start = (method === 1 ? itemData!.start : 0) + base + offset
      const limit = method === 1 ? itemData!.end : bytes.length
      if (length === 0 || start + length > limit || size + length > bytes.length) throw new Error('Invalid HEIF Exif extent')
      ranges.push(bytes.subarray(start, start + length))
      size += length
    }
    if (exifItem) {
      const payload = new Uint8Array(size)
      let offset = 0
      for (const range of ranges) {
        payload.set(range, offset)
        offset += range.length
      }
      const tiffStart = 4 + new DataView(payload.buffer).getUint32(0)
      if (tiffStart + 8 > payload.length) throw new Error('Invalid HEIF Exif TIFF offset')
      yield payload.subarray(tiffStart)
      if (!ids.size) return
    }
  }
  throw new Error('Missing HEIF Exif item')
}
