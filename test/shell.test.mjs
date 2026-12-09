import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import config from '../vite.config.ts'

test('development and preview use the authorized local origin', () => {
  assert.deepEqual(config.server, { port: 5173, strictPort: true })
  assert.deepEqual(config.preview, config.server)
})

test('the application shell declares Traditional Chinese', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8')
  assert.match(html, /<html lang="zh-Hant">/)
  assert.match(html, /<title>GuideMap<\/title>/)
})
