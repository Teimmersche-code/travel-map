import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import config from '../vite.config.ts'

test('development and preview use the authorized local origin', () => {
  const { proxy, ...server } = config.server
  assert.deepEqual(server, { port: 5173, strictPort: true })
  assert.deepEqual(config.preview, server)
  assert.equal(proxy['/__maps_site/'].target, 'https://travel-map-ba5ce-tiles.web.app')
  assert.equal(proxy['/__maps_site/'].rewrite('/__maps_site/manifest.json'), '/manifest.json')
})

test('the application shell declares Traditional Chinese', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8')
  assert.match(html, /<html lang="zh-Hant">/)
  assert.match(html, /<title>GuideMap<\/title>/)
})

test('the release guard allows Worker routes and rejects a renamed maps test page', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'travel-map-guard-'))
  const output = join(cwd, 'dist')
  await mkdir(output)
  t.after(async () => {
    await Promise.all(['app.js', 'extra.html'].map(file => rm(join(output, file), { force: true })))
    await rmdir(output)
    await rmdir(cwd)
  })
  await writeFile(join(output, 'app.js'), 'fetch("/maps/jobs")')
  const guard = fileURLToPath(new URL('../scripts/check-no-maps-dev.mjs', import.meta.url))
  const check = () => spawnSync(process.execPath, [guard], { cwd, encoding: 'utf8' })
  assert.equal(check().status, 0)
  const developmentPage = await readFile(new URL('../dev/maps.html', import.meta.url))
  await writeFile(join(output, 'extra.html'), developmentPage)
  const rejected = check()
  assert.notEqual(rejected.status, 0)
  assert.match(rejected.stderr, /local maps test page was included/)
})
