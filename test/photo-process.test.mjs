import assert from 'node:assert/strict'
import test from 'node:test'
import { encodePhoto, hasPhotoMetadata, photoByteLimit, photoDimensions, stripPhotoMetadata } from '../src/photos/process.ts'

const bytes = (...parts) => new Uint8Array(Buffer.concat(parts.map(part => Buffer.from(part))))
const segment = (marker, payload) => bytes([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 255], payload)
const soi = [0xff, 0xd8]
const eoi = [0xff, 0xd9]
const scanHeader = segment(0xda, [1, 1, 0, 0, 63, 0])
const scan = bytes(scanHeader, [0x39, 0xff, 0x00, 0xe1, 0xff, 0xd0, 0x3a])
const app0 = segment(0xe0, Buffer.from('JFIF\0fixture'))
const app2 = segment(0xe2, Buffer.from('ICC_PROFILE\0fixture'))
const app13 = segment(0xed, Buffer.from('Photoshop 3.0\0fixture'))
const xmp = segment(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0fixture'))

// Little-endian TIFF with a GPS IFD containing synthetic coordinates.
const gpsExif = segment(0xe1, bytes(Buffer.from('Exif\0\0'), [
  0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x25, 0x88, 4, 0, 1, 0, 0, 0, 26, 0, 0, 0, 0, 0, 0, 0,
  1, 0, 2, 0, 5, 0, 3, 0, 0, 0, 44, 0, 0, 0, 0, 0, 0, 0, 12, 0, 0, 0, 1, 0, 0, 0,
  34, 0, 0, 0, 1, 0, 0, 0, 56, 0, 0, 0, 1, 0, 0, 0,
]))

test('removes EXIF with GPS, XMP, and IPTC while preserving other segments and every scan byte', () => {
  const original = bytes(soi, app0, gpsExif, app2, xmp, app13, scan, xmp, app13, scan, eoi)
  const cleaned = stripPhotoMetadata(original)
  assert.equal(hasPhotoMetadata(original), true)
  assert.equal(hasPhotoMetadata(bytes(soi, app13, scan, eoi)), true)
  assert.equal(hasPhotoMetadata(bytes(soi, xmp, scan, eoi)), true)
  assert.equal(hasPhotoMetadata(cleaned), false)
  assert.deepEqual(cleaned, bytes(soi, app0, app2, scan, scan, eoi))
})

test('rejects missing scans, invalid or truncated segments, and trailing bytes', () => {
  for (const invalid of [bytes(scan, eoi), bytes(soi, eoi), bytes(soi, [0xff, 0xe1, 0, 12], eoi),
    bytes(soi, scan), bytes(soi, scan, eoi, app13)]) {
    assert.throws(() => stripPhotoMetadata(invalid), /JPEG/)
  }
})

test('rounds the short edge and never upscales or rounds a dimension down to zero', () => {
  for (const [w, h, width, height] of [[5000, 2400, 1280, 614], [1001, 2000, 641, 1280],
    [4000, 4000, 1280, 1280], [23, 901, 23, 901], [1, 5000, 1, 1280], [5000, 1, 1280, 1]]) {
    assert.deepEqual(photoDimensions(w, h), { width, height })
  }
})

function encodeSizes(...sizes) {
  const tried = []
  const encode = quality => {
    const size = sizes[Math.min(tried.length, sizes.length - 1)]
    tried.push(quality)
    return Promise.resolve(bytes(soi, app13, scanHeader, new Uint8Array(size - 4 - scanHeader.length), eoi))
  }
  return { tried, encode }
}

test('stops at the first output meeting the target after metadata removal', async () => {
  const { tried, encode } = encodeSizes(900_001, 300_000)
  assert.equal((await encodePhoto(encode)).length, 300_000)
  assert.deepEqual(tried, [0.75, 0.65])
})

test('uses the highest quality within the hard limit when no output meets the target', async () => {
  const { tried, encode } = encodeSizes(photoByteLimit + 1, photoByteLimit, 400_000)
  assert.equal((await encodePhoto(encode)).length, photoByteLimit)
  assert.deepEqual(tried, [0.75, 0.65, 0.55, 0.45, 0.35, 0.25, 0.15])
})

test('rejects an oversized JPEG once quality reaches the floor', async () => {
  const { tried, encode } = encodeSizes(photoByteLimit + 1)
  await assert.rejects(encodePhoto(encode), /900,000 bytes/)
  assert.equal(tried.at(-1), 0.15)
})
