import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

test('browser archives migrate in place and stream, retry, and resume with only mocked maps', { timeout: 60_000 }, async t => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } })
  t.after(() => server.close())
  await server.listen()
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`
  const browser = await chromium.launch(process.env.TRAVEL_MAP_TEST_BROWSER
    ? { executablePath: process.env.TRAVEL_MAP_TEST_BROWSER } : { channel: 'msedge' })
  t.after(() => browser.close())
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const unexpected = []
  await context.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin === origin && url.pathname === '/archive-test') {
      await route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Mock archive test</title>' })
    } else if (url.origin === origin && !url.pathname.startsWith('/__maps_site/')) await route.continue()
    else { unexpected.push(url.pathname); await route.abort() }
  })
  const page = await context.newPage()
  await page.goto(origin + '/archive-test')

  const initial = await page.evaluate(async () => {
    const { listStored, readBlob } = await import('/src/offline/storage.ts')
    const { mapFile } = await import('/src/offline/regions.ts')
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('travel-map-offline-v1', 1)
      request.onupgradeneeded = () => {
        for (const store of ['regions', 'blobs', 'usage']) request.result.createObjectStore(store)
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const seed = [
      ['legacy', '/tiles/legacy.pmtiles', '2026-12-02', 'original'],
      ['current', mapFile('current'), '2026-12-02', 'current'],
      ['dual', '/tiles/dual.pmtiles', '2026-12-03', 'keep-old-key'],
      ['dual', mapFile('dual'), '2026-12-02', 'discard-metadata'],
      ['keep-new', '/tiles/keep-new.pmtiles', '2026-12-01', 'older'],
      ['keep-new', mapFile('keep-new'), '2026-12-02', 'keep-new-key'],
    ]
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['regions', 'blobs'], 'readwrite')
      tx.oncomplete = resolve
      tx.onabort = () => reject(tx.error)
      for (const [name, file, date, key] of seed) {
        const region = { name, file, bbox: [0, 0, 0.1, 0.1], sizeBytes: key.length, builtAt: `${date}T00:00:00Z` }
        tx.objectStore('regions').put({ region, key, backend: 'blob' }, file)
        tx.objectStore('blobs').put(new Blob([key]), key)
      }
    })
    const entries = await listStored()
    const repeated = await listStored()
    const keys = await new Promise(resolve => {
      const request = db.transaction('regions').objectStore('regions').getAllKeys()
      request.onsuccess = () => resolve(request.result)
    })
    db.close()
    return { version: db.version, keys, idempotent: JSON.stringify(entries) === JSON.stringify(repeated),
      rows: await Promise.all(entries.map(async item => [item.region.name, await (await readBlob(item)).text()])) }
  })
  assert.equal(initial.version, 1)
  assert.ok(initial.idempotent)
  assert.equal(initial.keys.length, 4)
  assert.ok(initial.keys.every(key => key.startsWith('https://travel-map-ba5ce-tiles.web.app/')))
  assert.deepEqual(Object.fromEntries(initial.rows), { legacy: 'original', current: 'current', dual: 'keep-old-key', 'keep-new': 'keep-new-key' })

  const result = await page.evaluate(async () => {
    const { listStored, downloadMaps, readBlob, todayUsage } = await import('/src/offline/storage.ts')
    const { mapFile } = await import('/src/offline/regions.ts')
    const createWritable = FileSystemFileHandle.prototype.createWritable
    const fetchOriginal = window.fetch
    const events = []
    const progress = []
    const txt = value => new TextEncoder().encode(value)
    const region = (name, sizeBytes) => ({ name, file: mapFile(name), bbox: [0, 0, 0.1, 0.1], sizeBytes, builtAt: '2026-12-05T00:00:00Z' })
    const a = region('new-map', 5), b = region('legacy', 5), changed = region('changed', 4)
    const root = await navigator.storage.getDirectory()
    const directory = await root.getDirectoryHandle('travel-map-offline-v1', { create: true })
    const orphan = `download-${crypto.randomUUID()}.pmtiles`
    await directory.getFileHandle(orphan, { create: true })
    let interrupt = true
    let revised = false
    FileSystemFileHandle.prototype.createWritable = function (...args) {
      events.push('open-writable')
      return createWritable.apply(this, args)
    }
    window.fetch = async (input, init) => {
      const url = new URL(input, location.origin)
      if (!url.pathname.startsWith('/__maps_site/')) return fetchOriginal(input, init)
      const path = url.pathname.split('/').pop()
      events.push(path)
      if (path === 'manifest.json') {
        revised = true
        return Response.json([{ ...changed, file: 'changed.pmtiles', sizeBytes: 5 }])
      }
      if (path === 'changed.pmtiles' && !revised) return new Response('new!!')
      if (path !== 'legacy.pmtiles' || !interrupt) return new Response('new!!')
      let sent = false
      return new Response(new ReadableStream({ pull(controller) {
        if (sent) controller.error(new TypeError('mock connection interrupted'))
        else { controller.enqueue(txt('ne')); sent = true }
      } }, { highWaterMark: 0 }))
    }
    const signal = new AbortController().signal
    const show = value => progress.push([value.region.name, value.completed, value.received, value.totalReceived, value.totalBytes])
    let message
    try { await downloadMaps([a, b], signal, show) } catch (error) { message = error.message }
    const readInstalled = async () => Object.fromEntries(await Promise.all((await listStored()).map(async item =>
      [item.region.name, [item.backend, await (await readBlob(item)).text()]])))
    const interrupted = await readInstalled()
    const prior = (await listStored()).find(item => item.region.name === 'legacy')
    interrupt = false
    await downloadMaps([a, b], signal, show)
    FileSystemFileHandle.prototype.createWritable = async () => { throw new Error('mock unsupported writable') }
    await downloadMaps([changed], signal, show)
    const final = await readInstalled()
    const WorkerOriginal = window.Worker
    window.Worker = class { constructor() { throw new Error('mock unsupported sync writer') } }
    await downloadMaps([region('fallback', 5)], signal, show)
    window.Worker = WorkerOriginal
    FileSystemFileHandle.prototype.createWritable = createWritable
    window.fetch = fetchOriginal
    return { message, events, progress, interrupted, final, installed: await readInstalled(), usage: await todayUsage(),
      oldFileGone: !await readBlob(prior).then(() => true, () => false),
      orphanGone: !await directory.getFileHandle(orphan).then(() => true, () => false) }
  })
  assert.match(result.message, /下載中斷/)
  assert.deepEqual(result.interrupted['new-map'], ['opfs', 'new!!'])
  assert.deepEqual(result.interrupted.legacy, ['blob', 'original'])
  assert.deepEqual(result.final.legacy, ['opfs', 'new!!'])
  assert.deepEqual(result.final.changed, ['opfs', 'new!!'])
  assert.deepEqual(result.installed.fallback, ['cache', 'new!!'])
  assert.ok(result.oldFileGone)
  assert.ok(result.orphanGone)
  assert.deepEqual(result.events.filter(path => path !== 'open-writable'), [
    'new-map.pmtiles', 'legacy.pmtiles', 'legacy.pmtiles', 'changed.pmtiles', 'manifest.json', 'changed.pmtiles', 'fallback.pmtiles',
  ])
  assert.equal(result.events[0], 'open-writable')
  assert.ok(result.progress.some(([name, completed, received, totalReceived, totalBytes]) =>
    name === 'legacy' && completed === 1 && received === 2 && totalReceived === 7 && totalBytes === 10))
  assert.equal(result.usage, 27)

  const second = await context.newPage()
  await second.goto(origin + '/archive-test')
  async function startDownload({ name, hold }) {
    const { downloadMaps } = await import('/src/offline/storage.ts')
    const { mapFile } = await import('/src/offline/regions.ts')
    const previous = window.fetch
    window.mapRequests = 0
    window.fetch = async (input, init) => {
      if (!String(input).startsWith('/__maps_site/')) return previous(input, init)
      window.mapRequests++
      return new Response(new ReadableStream({ start(controller) {
        const finish = () => { controller.enqueue(Uint8Array.of(1)); controller.close() }
        if (hold) window.finishMap = finish
        else finish()
      } }))
    }
    const region = { name, file: mapFile(name), bbox: [0, 0, 0.1, 0.1], sizeBytes: 1, builtAt: '2026-12-05T00:00:00Z' }
    window.downloadResult = downloadMaps([region], new AbortController().signal, () => {}).then(() => 'done', error => error.message)
  }
  await page.evaluate(startDownload, { name: 'first-tab', hold: true })
  await page.waitForFunction(() => window.mapRequests === 1)
  await second.evaluate(startDownload, { name: 'second-tab', hold: false })
  await second.waitForFunction(async () => (await navigator.locks.query()).pending.some(lock => lock.name.endsWith('/download')))
  assert.equal(await second.evaluate(() => window.mapRequests), 0)
  await page.evaluate(() => window.finishMap())
  assert.equal(await page.evaluate(() => window.downloadResult), 'done')
  assert.equal(await second.evaluate(() => window.downloadResult), 'done')
  assert.equal(await second.evaluate(() => window.mapRequests), 1)
  assert.deepEqual(unexpected, [])
})
