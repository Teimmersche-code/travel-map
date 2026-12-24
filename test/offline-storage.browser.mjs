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
  await context.addInitScript(() => {
    const postMessage = Worker.prototype.postMessage
    window.rejectedHandles = 0
    Worker.prototype.postMessage = function (message, ...args) {
      if ([message, ...Object.values(message)].some(value => value instanceof FileSystemHandle)) {
        window.rejectedHandles++
        throw new DOMException('mock Safari handle serialization', 'DataCloneError')
      }
      return postMessage.call(this, message, ...args)
    }
  })
  const unexpected = []
  await context.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin === origin && url.pathname === '/archive-test') {
      await route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Mock archive test</title>' })
    } else if (url.origin === origin && !url.pathname.startsWith('/__maps_site/')) await route.continue()
    else { unexpected.push(url.pathname); await route.abort() }
  })
  const page = await context.newPage()
  await page.goto(origin + '/archive-test?diag=1')

  const initial = await page.evaluate(async () => {
    const { listStored, readBlob, deleteArchive } = await import('/src/offline/storage.ts')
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
      ['remove', '/tiles/remove.pmtiles', '2026-12-01', 'remove-old'],
      ['remove', mapFile('remove'), '2026-12-02', 'remove-new'],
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
    const put = IDBObjectStore.prototype.put
    const transaction = IDBDatabase.prototype.transaction
    let readwrites = 0
    IDBDatabase.prototype.transaction = function (...args) {
      if (args[0] === 'regions' && args[1] === 'readwrite') readwrites++
      return transaction.apply(this, args)
    }
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'regions') throw new DOMException('mock full phone', 'QuotaExceededError')
      return put.apply(this, args)
    }
    const fallback = (await listStored()).find(item => item.region.name === 'legacy')
    const fallbackFile = fallback.region.file
    const fallbackText = await (await readBlob(fallback)).text()
    await deleteArchive(mapFile('remove'))
    IDBObjectStore.prototype.put = put
    const entries = await listStored()
    readwrites = 0
    const repeated = await listStored()
    IDBDatabase.prototype.transaction = transaction
    const keys = await new Promise(resolve => {
      const request = db.transaction('regions').objectStore('regions').getAllKeys()
      request.onsuccess = () => resolve(request.result)
    })
    db.close()
    return { version: db.version, keys, readwrites, fallbackFile, fallbackText, idempotent: JSON.stringify(entries) === JSON.stringify(repeated),
      rows: await Promise.all(entries.map(async item => [item.region.name, await (await readBlob(item)).text()])) }
  })
  assert.equal(initial.version, 1)
  assert.ok(initial.idempotent)
  assert.equal(initial.readwrites, 0)
  assert.match(initial.fallbackFile, /^https:\/\/travel-map-ba5ce-tiles\.web\.app\/legacy\.pmtiles$/)
  assert.equal(initial.fallbackText, 'original')
  assert.equal(initial.keys.length, 4)
  assert.ok(initial.keys.every(key => key.startsWith('https://travel-map-ba5ce-tiles.web.app/')))
  assert.deepEqual(Object.fromEntries(initial.rows), { legacy: 'original', current: 'current', dual: 'keep-old-key', 'keep-new': 'keep-new-key' })

  const result = await page.evaluate(async () => {
    const { listStored, downloadMaps, readBlob, todayUsage } = await import('/src/offline/storage.ts')
    const { mapFile } = await import('/src/offline/regions.ts')
    const createWritable = FileSystemFileHandle.prototype.createWritable
    const NativeWorker = window.Worker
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
    const leftovers = async () => {
      const saved = new Set((await listStored()).filter(item => item.backend === 'opfs').map(item => item.key))
      const extra = []
      for await (const key of directory.keys()) if (!saved.has(key)) extra.push(key)
      return extra
    }
    const interrupted = await readInstalled()
    const interruptedLeftovers = await leftovers()
    const prior = (await listStored()).find(item => item.region.name === 'legacy')
    interrupt = false
    await downloadMaps([a, b], signal, show)
    await downloadMaps([changed], signal, show)
    const final = await readInstalled()
    const workerEvents = events.splice(0)
    let failedProbeTerminated = false
    window.Worker = class extends NativeWorker {
      postMessage(command) { super.postMessage({ ...command, fileName: 'invalid/name' }) }
      terminate() { failedProbeTerminated = true; super.terminate() }
    }
    await downloadMaps([region('writable-fallback', 5)], signal, show)
    window.Worker = class { constructor() { throw new DOMException('mock unsupported sync writer', 'NotSupportedError') } }
    FileSystemFileHandle.prototype.createWritable = async () => {
      events.push('reject-writable')
      throw new DOMException('mock unsupported writable', 'SecurityError')
    }
    await downloadMaps([region('fallback', 5)], signal, show)
    window.Worker = NativeWorker
    FileSystemFileHandle.prototype.createWritable = createWritable
    window.fetch = fetchOriginal
    const { getDiagnostics } = await import('/src/firebase/diagnostics.ts')
    const diagnostics = getDiagnostics().events.map(event => event.message).reverse()
    return { diagnostics, message, events, workerEvents, failedProbeTerminated, progress, interrupted, final, interruptedLeftovers,
      finalLeftovers: await leftovers(), installed: await readInstalled(), usage: await todayUsage(),
      oldFileGone: !await readBlob(prior).then(() => true, () => false),
      orphanGone: !await directory.getFileHandle(orphan).then(() => true, () => false) }
  })
  assert.match(result.message, /下載中斷/)
  assert.deepEqual(result.interrupted['new-map'], ['opfs', 'new!!'])
  assert.deepEqual(result.interrupted.legacy, ['blob', 'original'])
  assert.deepEqual(result.final.legacy, ['opfs', 'new!!'])
  assert.deepEqual(result.final.changed, ['opfs', 'new!!'])
  assert.deepEqual(result.installed['writable-fallback'], ['opfs', 'new!!'])
  assert.deepEqual(result.installed.fallback, ['cache', 'new!!'])
  assert.ok(result.failedProbeTerminated)
  assert.deepEqual(result.diagnostics, [
    '離線地圖寫入方式：worker',
    '離線地圖寫入方式：worker',
    '離線地圖寫入方式：worker',
    '離線地圖寫入方式 worker 不可用 · TypeError',
    '離線地圖寫入方式：writable',
    '離線地圖寫入方式 worker 不可用 · NotSupportedError',
    '離線地圖寫入方式 writable 不可用 · SecurityError',
    '離線地圖寫入方式：cache',
  ])
  assert.ok(result.oldFileGone)
  assert.ok(result.orphanGone)
  assert.deepEqual(result.interruptedLeftovers, [])
  assert.deepEqual(result.finalLeftovers, [])
  assert.deepEqual(result.workerEvents, [
    'new-map.pmtiles', 'legacy.pmtiles', 'legacy.pmtiles', 'changed.pmtiles', 'manifest.json', 'changed.pmtiles',
  ])
  assert.deepEqual(result.events, ['open-writable', 'open-writable', 'writable-fallback.pmtiles', 'reject-writable', 'fallback.pmtiles'])
  assert.ok(result.progress.some(([name, completed, received, totalReceived, totalBytes]) =>
    name === 'legacy' && completed === 1 && received === 2 && totalReceived === 7 && totalBytes === 10))
  assert.equal(result.usage, 32)

  const departure = await page.evaluate(async () => {
    const { downloadMaps, listStored, readBlob } = await import('/src/offline/storage.ts')
    const { mapFile } = await import('/src/offline/regions.ts')
    const fetch = window.fetch
    const root = await navigator.storage.getDirectory()
    const directory = await root.getDirectoryHandle('travel-map-offline-v1')
    const before = (await Array.fromAsync(directory.keys())).sort()
    const region = { name: 'pagehide', file: mapFile('pagehide'), bbox: [0, 0, 0.1, 0.1],
      sizeBytes: 4, builtAt: '2026-12-05T00:00:00Z' }
    window.fetch = async (_, { signal }) => new Response(new ReadableStream({ start(controller) {
      controller.enqueue(Uint8Array.of(1, 2))
      signal.addEventListener('abort', () => controller.error(signal.reason), { once: true })
    } }))
    const download = progress => downloadMaps([region], new AbortController().signal, progress)
    const error = await download(({ received }) => {
      if (received) window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
    }).then(() => '', error => error.message)
    const after = (await Array.fromAsync(directory.keys())).sort()
    window.fetch = async () => new Response(Uint8Array.of(1, 2, 3, 4))
    await download(() => {})
    window.fetch = fetch
    const item = (await listStored()).find(item => item.region.name === region.name)
    const final = (await Array.fromAsync(directory.keys())).sort()
    return { error, before, after, final, key: item.key, bytes: [...new Uint8Array(await (await readBlob(item)).arrayBuffer())] }
  })
  assert.equal(departure.error, '下載中斷，有網路時按繼續下載')
  assert.deepEqual(departure.after, departure.before)
  assert.deepEqual(departure.final, [...departure.before, departure.key].sort())
  assert.deepEqual(departure.bytes, [1, 2, 3, 4])

  const failures = await page.evaluate(async () => {
    const { downloadMaps } = await import('/src/offline/storage.ts')
    const { mapFile } = await import('/src/offline/regions.ts')
    const writable = FileSystemFileHandle.prototype.createWritable
    const fetch = window.fetch
    const estimate = navigator.storage.estimate
    const NativeWorker = window.Worker
    const openCache = window.caches.open
    const put = IDBObjectStore.prototype.put
    const quotaError = () => new DOMException('mock full phone', 'QuotaExceededError')
    const region = { name: 'failure', file: mapFile('failure'), bbox: [0, 0, 0.1, 0.1],
      sizeBytes: 5_000_000, builtAt: '2026-12-05T00:00:00Z' }
    let opens = 0
    let requests = 0
    window.Worker = class { constructor() { throw new Error('mock unsupported sync writer') } }
    window.fetch = async () => { requests++; throw new TypeError('mock unreachable host') }
    navigator.storage.estimate = async () => ({ quota: 9_000_000, usage: 0 })
    const attempt = async () => downloadMaps([region], new AbortController().signal, () => {}).then(() => '', error => error.message)
    FileSystemFileHandle.prototype.createWritable = function (...args) {
      if (++opens === 2) throw quotaError()
      return writable.apply(this, args)
    }
    const receiveQuota = await attempt()
    opens = 0
    FileSystemFileHandle.prototype.createWritable = function (...args) {
      if (++opens === 2) throw new Error('mock file opening error')
      return writable.apply(this, args)
    }
    const openFailure = await attempt()
    const requestsBeforeFetchFailure = requests
    FileSystemFileHandle.prototype.createWritable = writable
    const fetchFailure = await attempt()
    navigator.storage.estimate = async () => ({ quota: 3_000_000, usage: 0 })
    const insufficient = await attempt()
    navigator.storage.estimate = async () => ({ quota: 9_000_000, usage: 0 })
    FileSystemFileHandle.prototype.createWritable = async () => { throw quotaError() }
    window.Worker = class { constructor() { throw quotaError() } }
    window.caches.open = async () => { throw quotaError() }
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'blobs') throw quotaError()
      return put.apply(this, args)
    }
    const probeQuota = await attempt()
    navigator.storage.estimate = async () => { throw new Error('mock unavailable estimate') }
    const unknownQuota = await attempt()
    IDBObjectStore.prototype.put = put
    window.caches.open = openCache
    window.Worker = NativeWorker
    FileSystemFileHandle.prototype.createWritable = writable
    navigator.storage.estimate = estimate
    window.fetch = fetch
    return { receiveQuota, openFailure, requestsBeforeFetchFailure, fetchFailure, insufficient, probeQuota, unknownQuota, requests }
  })
  assert.equal(failures.receiveQuota, '裝置空間不足，還需要約 5 MB')
  assert.equal(failures.probeQuota, failures.receiveQuota)
  assert.equal(failures.unknownQuota, failures.receiveQuota)
  assert.equal(failures.insufficient, '裝置空間不足，還需要約 2 MB')
  assert.equal(failures.openFailure, '下載中斷，有網路時按繼續下載')
  assert.match(failures.fetchFailure, /^地圖主機暫時無法下載/)
  assert.equal(failures.requestsBeforeFetchFailure, 0)
  assert.equal(failures.requests, 1)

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
  for (const tab of [page, second]) assert.equal(await tab.evaluate(() => window.rejectedHandles), 0)
  assert.deepEqual(unexpected, [])
})
