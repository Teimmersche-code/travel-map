import assert from 'node:assert/strict'
import test from 'node:test'
import { buildProgress, failedTripBuild, isSubmittedJob, prepareAction, prepareSecondaryAction, settingsReminder,
  tripMapRows } from '../src/offline/prepare-state.ts'
import { clearPreparations, readPreparation, removePreparation, retainPreparations, savePreparation } from '../src/offline/preparation-record.ts'
import { mapFile } from '../src/offline/regions.ts'

test('the preparation page chooses the first available primary action', () => {
  const facts = { retryBuild: true, build: 1, join: 1, retryDownload: 1, download: 1, update: 1, building: false, ready: true }
  for (const action of ['retryBuild', 'build', 'join', 'retryDownload', 'download', 'update']) {
    assert.equal(prepareAction(facts), action)
    facts[action] = action === 'retryBuild' ? false : 0
  }
  assert.equal(prepareAction({ ...facts, building: true }), undefined)
  assert.equal(prepareAction(facts), 'done')
  assert.equal(prepareAction({ ...facts, ready: false }), undefined)
  assert.equal(prepareAction({ ...facts, building: true, build: 1, join: 1, download: 1 }), 'download')
})

test('settings prioritizes the trip job, missing maps, downloads and updates', () => {
  const facts = { failed: true, building: true, missing: 2, download: 3, update: 4 }
  assert.deepEqual(settingsReminder(facts), { label: '打包失敗', danger: true })
  facts.failed = false
  assert.equal(settingsReminder(facts).label, '打包中')
  facts.building = false
  assert.equal(settingsReminder(facts).label, '缺 2 張地圖')
  facts.missing = 0
  assert.equal(settingsReminder(facts).label, '3 張地圖未下載')
  facts.download = 0
  assert.equal(settingsReminder(facts).label, '4 張地圖有新版本')
  facts.update = 0
  assert.equal(settingsReminder(facts), undefined)
})

test('after a failed build the second action follows join, resume, download and update order', () => {
  const order = ['join', 'retryDownload', 'download', 'update']
  for (let flags = 0; flags < 16; flags++) {
    const facts = Object.fromEntries(order.map((action, index) => [action, Number(!!(flags & (1 << index)))]))
    assert.equal(prepareSecondaryAction(facts), order.find(action => facts[action]))
  }
})

const bbox = [0, 0, 0.2, 0.2]
const region = { file: mapFile('star-bay'), name: 'star-bay', label: '星灣', sizeBytes: 100, bbox, builtAt: '2024-12-05T00:00:00Z' }

test('the current manifest decides versions and only a fresh manifest can mark a map removed', () => {
  const updated = { ...region, label: '星灣新版', builtAt: '2026-12-05T00:00:00Z' }
  assert.deepEqual(tripMapRows([region], { fresh: true, regions: [updated] }, [region]), [
    { region: updated, saved: region, removed: false, label: '星灣新版', update: true },
  ])
  assert.equal(tripMapRows([region], { fresh: false, regions: [] }, [region])[0].removed, false)
  assert.equal(tripMapRows([region], { fresh: true, regions: [] }, [region])[0].removed, true)
})

test('uncertain results match the request and a new job ID, with a two minute fallback for unknown status', () => {
  const map = { name: region.name, label: region.label, bbox }
  const job = { id: 'fixture', kind: 'build', maps: [map], state: 'running', step: { key: 'build' },
    requestedAt: '2026-12-23T12:00:00.000Z' }
  const result = { job, state: 'running' }
  const request = { kind: 'build', maps: [map] }
  const sentAt = Date.parse(job.requestedAt)
  for (const skew of [-60_000, 60_000]) {
    assert.ok(isSubmittedJob(result, request, { sentAt: sentAt + skew, previousId: 'previous' }))
    assert.ok(isSubmittedJob(result, request, { sentAt: sentAt + skew }))
  }
  assert.ok(isSubmittedJob(result, request, { sentAt: sentAt + 180_000, previousId: null }))
  assert.ok(!isSubmittedJob(result, request, { sentAt, previousId: job.id }))
  assert.ok(!isSubmittedJob(result, request, { sentAt: sentAt + 120_001 }))
  assert.ok(!isSubmittedJob(result, request, { sentAt: sentAt - 120_001 }))
  assert.ok(!isSubmittedJob(result, { ...request, maps: [{ ...map, bbox: [0, 0, 0.3, 0.3] }] }, { sentAt }))
  assert.ok(!isSubmittedJob(result, { ...request, maps: [{ ...map, name: 'other' }] }, { sentAt }))
  assert.ok(isSubmittedJob({ job: { ...job, kind: 'delete', maps: [{ name: map.name }] } },
    { kind: 'delete', names: [map.name] }, { sentAt }))
})

test('failed rebuilds are excluded even if the map covers places missing from this trip', () => {
  const map = { name: region.name, label: region.label, bbox }
  const job = { id: 'fixture', kind: 'build', maps: [map], state: 'failed' }
  const result = { job, state: 'failed' }
  const host = { regions: [region], fresh: true, fetchedAt: 1 }
  const missing = [{ id: 'fictional-place', lat: 0.1, lng: 0.1 }]
  assert.equal(failedTripBuild(result, [region], host, missing), undefined)
  assert.equal(failedTripBuild(result, [], host, missing), undefined)
  assert.deepEqual(failedTripBuild(result, [], { ...host, regions: [] }, missing), job)
  assert.equal(failedTripBuild(result, [], { ...host, regions: [], fetchedAt: null }, missing), undefined)
})

test('packaging progress never recedes within a job', () => {
  const job = { id: 'fixture', state: 'running', step: { key: 'build' } }
  const previous = buildProgress(job)
  assert.deepEqual(buildProgress({ ...job, step: { key: 'download' } }, previous), previous)
  assert.equal(buildProgress({ ...job, id: 'second', step: { key: 'download' } }, previous).value, 0.1)
})

test('preparation records are isolated per account and trip and can be pruned without touching other storage', t => {
  const rows = new Map([['unrelated', 'keep']])
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => rows.get(key), setItem: (key, value) => rows.set(key, value), removeItem: key => rows.delete(key),
    get length() { return rows.size }, key: index => [...rows.keys()][index],
  } })
  t.after(() => { if (original) Object.defineProperty(globalThis, 'localStorage', original); else delete globalThis.localStorage })
  savePreparation('one', 'trip', { completedAt: 123 })
  savePreparation('one', 'trip', { missingMaps: 2 })
  savePreparation('one', 'removed', { missingMaps: 1 })
  savePreparation('two', 'trip', { completedAt: 456 })
  retainPreparations('one', ['trip'])
  assert.deepEqual(readPreparation('one', 'trip'), { completedAt: 123, missingMaps: 2 })
  assert.deepEqual(readPreparation('one', 'removed'), {})
  assert.deepEqual(readPreparation('two', 'trip'), { completedAt: 456 })
  removePreparation('one', 'trip')
  assert.deepEqual(readPreparation('one', 'trip'), {})
  clearPreparations()
  assert.deepEqual([...rows], [['unrelated', 'keep']])
})
