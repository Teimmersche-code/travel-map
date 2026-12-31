import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'

await build({
  entryPoints: ['src/page.mjs'],
  outfile: 'dist/page.txt',
  bundle: true,
  format: 'esm',
})
await build({
  entryPoints: ['src/worker.mjs'],
  outfile: 'dist/worker.js',
  external: ['cloudflare:workers'],
  bundle: true,
  format: 'esm',
  loader: { '.html': 'text', '.css': 'text', '.png': 'binary', '.webmanifest': 'text', '.txt': 'text' },
  // Provider 1.5 的 CIMD 診斷會帶入外部網址。只保留程式內明確列出的紀錄。
  pure: ['console.warn'],
  minifySyntax: true,
})
// 套件內建的 onError 預設值由 Worker 的 onError 覆寫。
const bundle = (await readFile('dist/worker.js', 'utf8')).replace(
  /^\s*onError: .*console\.warn\(`OAuth error response: .*$/m, '')
if (/console\.(warn|error|debug|info|trace)\b/.test(bundle)) {
  throw new Error('請檢查套件的紀錄內容')
}
