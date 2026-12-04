import assert from 'node:assert/strict'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import {
  parsePhotoManifest, photoArchivePath, planPlacePhotoRestore, readArchiveImages, readPhotoArchives, readPhotoManifest, selectArchivePhotos,
} from '../src/photos/archive.ts'
import { photoByteLimit } from '../src/photos/process.ts'
import { backupFilename } from '../src/trips/download.ts'
import { exceedsStorageLimit, firestoreStorageLimit, summarizeUsage } from '../src/firebase/usage-estimate.ts'

const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xda, 0, 2, 5, 0xff, 0xd9)
const exif = Uint8Array.of(0xff, 0xd8, 0xff, 0xe1, 0, 2, ...jpeg.slice(2))
const photo = (photoId, order, placeId = 'not-a-real-place', data = jpeg) => ({
  file: photoArchivePath(placeId, photoId), photoId, placeId, placeName: '虛構星港',
  caption: '虛構備註', order, width: 2, height: 2, bytes: data.length,
})
const manifest = (photos = []) => ({
  format: 'travel-map-photos', version: 1, tripId: 'fictional-trip',
  tripName: '星港試走', exportedAt: '2026-12-05T01:02:03.000Z', photos,
})
const archiveFile = (name, metadata, images) => new File([
  zipSync({ 'manifest.json': strToU8(JSON.stringify(metadata)), ...images }, { level: 0 }),
], name, { type: 'application/zip' })

test('round-trips the manifest and extracts only its bounded JPEG entries', () => {
  const entry = photo('first', 3)
  const original = manifest([entry])
  const zip = zipSync({ 'manifest.json': strToU8(JSON.stringify(original)), [entry.file]: jpeg, 'unknown.jpg': jpeg }, { level: 0 })
  assert.deepEqual(readPhotoManifest(zip), original)
  assert.deepEqual(readArchiveImages(zip, original), { [entry.file]: jpeg })
  for (const invalid of [Uint8Array.of(1, 2), zip.subarray(0, -3), zipSync({ 'manifest.json': strToU8('{}') })]) {
    assert.throws(() => readPhotoManifest(invalid), /這不是本 App/)
  }
  const damaged = zip.slice()
  const imageStart = Buffer.from(damaged).indexOf(jpeg)
  assert(imageStart > 0)
  damaged[imageStart + 6] ^= 1
  assert.throws(() => readArchiveImages(damaged, original), /這不是本 App/)
})

test('rejects versions, malformed fields, traversal and duplicate filenames', () => {
  const entry = photo('first', 0)
  for (const invalid of [
    { ...manifest(), version: 2 }, { ...manifest(), format: 'foreign' }, { ...manifest(), exportedAt: 'yesterday' },
    manifest([entry, entry]), manifest([{ ...entry, photoId: '..', file: photoArchivePath(entry.placeId, '..') }]),
    manifest([{ ...entry, file: '../outside.jpg' }]), manifest([{ ...entry, width: -2 }]),
    manifest([{ ...entry, caption: '字'.repeat(501) }]),
  ]) assert.throws(() => parsePhotoManifest(invalid), /這不是本 App/)
})

test('keeps valid photos in order and reports missing places, bad JPEGs and overflow', async () => {
  const first = photo('first', 0)
  const last = photo('last', 4)
  const overflow = photo('overflow', 5)
  const deleted = photo('deleted', 0, 'deleted-place')
  const metadata = photo('metadata', 0, first.placeId, exif)
  const largeData = new Uint8Array(photoByteLimit + 1)
  const large = photo('large', 0, first.placeId, largeData)
  const unreadableData = Uint8Array.of(...jpeg.slice(0, -3), 2, 0xff, 0xd9)
  const unreadable = photo('unreadable', 0, first.placeId, unreadableData)
  const more = [1, 2, 3].map(order => photo('entry-' + order, order))
  const entries = [overflow, deleted, last, metadata, large, unreadable, ...more, first]
  const files = Object.fromEntries(entries.map(entry => [entry.file, jpeg]))
  files[metadata.file] = exif
  files[large.file] = largeData
  files[unreadable.file] = unreadableData
  const result = await selectArchivePhotos([{ name: 'fixture.zip', manifest: manifest(entries), images: files }],
    new Set([first.placeId]), async bytes => bytes[6] === 5)
  assert.deepEqual(result.photos.get(first.placeId).map(row => row.entry.photoId), ['first', 'entry-1', 'entry-2', 'entry-3', 'last'])
  assert.deepEqual(result.skipped.map(row => row.entry.photoId), ['deleted', 'metadata', 'large', 'unreadable', 'overflow'])
})

test('merges multiple ZIPs by place and photo ID, keeps the first valid copy, and estimates unique new bytes', async () => {
  const first = photo('0', 0)
  const invalid = photo('1', 1, first.placeId, exif)
  const second = { ...photo('1', 1), caption: '後一份備份的有效副本' }
  const duplicate = { ...first, caption: '後一份備份的重複副本' }
  const otherPlace = photo('0', 0, 'other-fictional-place')
  const older = archiveFile('older.zip', manifest([first, invalid]), { [first.file]: jpeg, [invalid.file]: exif })
  const newer = archiveFile('newer.zip', {
    ...manifest([duplicate, second, otherPlace]), exportedAt: '2026-12-05T01:02:04.000Z',
  }, { [duplicate.file]: jpeg, [second.file]: jpeg, [otherPlace.file]: jpeg })
  const places = new Set([first.placeId, otherPlace.placeId])
  const select = async files => selectArchivePhotos(await readPhotoArchives(files), places, async () => true)
  const forward = await select([older, newer])
  const reverse = await select([newer, older])
  assert.deepEqual(forward, reverse)
  const group = forward.photos.get(first.placeId)
  assert.deepEqual(group.map(({ entry }) => entry), [first, second])
  assert.deepEqual(forward.photos.get(otherPlace.placeId).map(({ entry }) => entry), [otherPlace])
  assert.equal(planPlacePhotoRestore(group, new Set()).bytes, jpeg.length * 2)
  const existing = planPlacePhotoRestore(group, new Set([first.photoId]))
  assert.deepEqual(existing.accepted.map(({ entry }) => entry), [second])
  assert.equal(existing.bytes, jpeg.length)
  const full = planPlacePhotoRestore(group, new Set(['0', '2', '3', '4', '5']))
  assert.equal(full.bytes, 0)
  assert.deepEqual(full.skipped.map(({ entry }) => entry), [second])
})

test('ignores file picker order even for equally named backups with identical manifests', async () => {
  const entry = photo('0', 0)
  const alternative = jpeg.slice()
  alternative[6]++
  const first = archiveFile('fictional.zip', manifest([entry]), { [entry.file]: jpeg })
  const second = archiveFile('fictional.zip', manifest([entry]), { [entry.file]: alternative })
  for (const files of [[first, second], [second, first]]) {
    const result = await selectArchivePhotos(await readPhotoArchives(files), new Set([entry.placeId]), async () => true)
    assert.deepEqual(result.photos.get(entry.placeId).map(photo => photo.data), [jpeg])
  }
})

test('rejects the whole ZIP selection and identifies the corrupt file', async () => {
  const entry = photo('0', 0)
  const good = archiveFile('星港-照片.zip', manifest([entry]), { [entry.file]: jpeg })
  const invalid = new File([Uint8Array.of(1, 2, 3)], '損壞照片.zip')
  for (const files of [[good, invalid], [invalid, good]]) {
    await assert.rejects(readPhotoArchives(files), /「損壞照片\.zip」這不是本 App 產生的照片 zip/)
  }
})

test('cleans filenames and uses the local date', () => {
  const date = new Date(2026, 11, 5, 8)
  assert.equal(backupFilename(' 星港/虛構:行程? ', '.photos.zip', date), '星港-虛構-行程--20261205.photos.zip')
  assert.equal(backupFilename('..', '.export.json', date), '行程-20261205.export.json')
})

test('estimates usage with cached photo averages or the default and checks the GiB boundary', () => {
  const input = [
    { id: 'one', name: '星港', documentBytes: 1200, photos: 2 },
    { id: 'two', name: '月港', documentBytes: 5000, photos: 3 },
  ]
  const result = summarizeUsage(input, { count: 2, bytes: 800_000 })
  assert.deepEqual(result.trips.map(trip => trip.id), ['two', 'one'])
  assert.equal(result.photos, 5)
  assert.equal(result.bytes, 2_006_200)
  assert.equal(summarizeUsage(input, { count: 0, bytes: 0 }).bytes, 1_506_200)
  assert.equal(exceedsStorageLimit(firestoreStorageLimit - 5, 5), false)
  assert.equal(exceedsStorageLimit(firestoreStorageLimit - 5, 6), true)
})
