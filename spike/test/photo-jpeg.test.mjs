import assert from 'node:assert/strict'
import test from 'node:test'
import { describePhotoExif, hasExif, stripJpegMetadata } from '../src/photo-jpeg.ts'

const bytes = (...parts) => new Uint8Array(Buffer.concat(parts.map(part => Buffer.from(part))))
const segment = (marker, payload) => bytes([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 255], payload)
const soi = [0xff, 0xd8]
const eoi = [0xff, 0xd9]
const app0 = segment(0xe0, Buffer.from('JFIF\0fixture'))
const app2 = segment(0xe2, Buffer.from('ICC_PROFILE\0fixture'))
const app13 = segment(0xed, Buffer.from('Photoshop 3.0\0fixture'))
const xmp = segment(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0fixture'))
const scan = bytes(segment(0xda, [1, 1, 0, 0, 63, 0]), [0x39, 0xff, 0x00, 0xe1, 0xff, 0xd0, 0x3a])

function tiffFixture(littleEndian) {
  const fields = [0x010f, 0x0110, 0x0132, 0x8769, 0x8825]
  const subIfd = 8 + 2 + 12 * fields.length + 4
  const tiff = new Uint8Array(subIfd + 2 + 12 + 4)
  const view = new DataView(tiff.buffer)
  view.setUint16(0, littleEndian ? 0x4949 : 0x4d4d)
  view.setUint16(2, 42, littleEndian)
  view.setUint32(4, 8, littleEndian)
  view.setUint16(8, fields.length, littleEndian)
  fields.forEach((field, index) => {
    const offset = 10 + 12 * index
    view.setUint16(offset, field, littleEndian)
    view.setUint16(offset + 2, 4, littleEndian)
    view.setUint32(offset + 4, 1, littleEndian)
    view.setUint32(offset + 8, field === 0x8769 ? subIfd : 123456, littleEndian)
  })
  view.setUint16(subIfd, 1, littleEndian)
  view.setUint16(subIfd + 2, 0x9003, littleEndian)
  return tiff
}

const exif = tiff => segment(0xe1, bytes(Buffer.from('Exif\0\0'), tiff))

test('strips all APP1 and APP13, preserving APP0, APP2, and scan bytes including stuffed FF and restart markers', () => {
  const jpeg = bytes(soi, app0, exif(tiffFixture(true)), app2, xmp, app13, scan, xmp, app13, scan, eoi)
  const cleaned = stripJpegMetadata(jpeg)
  assert.equal(hasExif(jpeg), true)
  assert.equal(hasExif(cleaned), false)
  assert.deepEqual(cleaned, bytes(soi, app0, app2, scan, scan, eoi))
  assert.deepEqual(stripJpegMetadata(cleaned), cleaned)
})

test('reports only IFD0 tag IDs and field presence for both TIFF byte orders', () => {
  for (const littleEndian of [true, false]) {
    const jpeg = bytes(soi, exif(tiffFixture(littleEndian)), scan, eoi)
    const report = describePhotoExif(jpeg)
    assert.match(report, /0x010F, 0x0110, 0x0132, 0x8769, 0x8825/)
    assert.match(report, /GPS IFD \(0x8825\)=有，DateTime=有，Make=有，Model=有/)
    assert.match(report, /DateTimeOriginal=有，DateTimeDigitized=無/)
    assert.doesNotMatch(report, /123456/)
  }
})

test('detects and strips malformed EXIF without needing to decode its fields', () => {
  const jpeg = bytes(soi, exif([0, 0]), xmp, app13, scan, eoi)
  assert.equal(hasExif(jpeg), true)
  assert.equal(describePhotoExif(jpeg), 'EXIF 欄位無法解析')
  assert.deepEqual(stripJpegMetadata(jpeg), bytes(soi, scan, eoi))
  assert.throws(() => stripJpegMetadata(bytes(soi, [0xff, 0xe1, 0, 12], eoi)), /JPEG/)
})

function uint32(value) {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32BE(value)
  return buffer
}

function box(type, ...parts) {
  const payload = bytes(...parts)
  return bytes(uint32(8 + payload.length), Buffer.from(type), payload)
}

test('diagnoses a HEIC Exif item with a TIFF offset and split extents in idat', () => {
  const tiff = tiffFixture(false)
  const payload = bytes(uint32(6), Buffer.from('Exif\0\0'), tiff)
  const item = box('infe', [2, 0, 0, 0, 0, 7, 0, 0], Buffer.from('Exif\0'))
  const iinf = box('iinf', [0, 0, 0, 0, 0, 1], item)
  const split = 15
  const iloc = box('iloc', [
    1, 0, 0, 0, 0x44, 0, 0, 1, 0, 7, 0, 1, 0, 0, 0, 2
  ], uint32(0), uint32(split), uint32(split + 1), uint32(payload.length - split))
  const idat = box('idat', payload.subarray(0, split), [0], payload.subarray(split))
  const heic = bytes(box('ftyp', Buffer.from('heic'), uint32(0)), box('meta', [0, 0, 0, 0], iinf, iloc, idat))
  assert.equal(describePhotoExif(heic), describePhotoExif(bytes(soi, exif(tiff), scan, eoi)))
})

test('diagnoses a HEIC Exif item located by its absolute file offset', () => {
  const tiff = tiffFixture(true)
  const payload = bytes(uint32(0), tiff)
  const ftyp = box('ftyp', Buffer.from('heic'), uint32(0))
  const mdat = box('mdat', payload)
  const item = box('infe', [2, 0, 0, 0, 0, 7, 0, 0], Buffer.from('Exif\0'))
  const iinf = box('iinf', [0, 0, 0, 0, 0, 1], item)
  const iloc = box('iloc', [0, 0, 0, 0, 0x44, 0, 0, 1, 0, 7, 0, 0, 0, 1],
    uint32(ftyp.length + 8), uint32(payload.length))
  const heic = bytes(ftyp, mdat, box('meta', [0, 0, 0, 0], iinf, iloc))
  assert.match(describePhotoExif(heic), /GPS IFD \(0x8825\)=有/)
})
