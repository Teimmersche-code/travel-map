import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const trial = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  root: trial('../'),
  publicDir: false,
  server: {
    fs: { allow: [trial('../../')] },
  },
  build: {
    outDir: trial('./dist-trial/'),
    emptyOutDir: true,
    rollupOptions: { input: trial('../dayrow.html') },
  },
  plugins: [{
    name: 'dayrow-entry',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const entry = bundle['dayrow.html']
        if (!entry || entry.type !== 'asset') throw new Error('Missing dayrow.html output')
        delete bundle['dayrow.html']
        entry.fileName = 'index.html'
        bundle[entry.fileName] = entry
      },
    },
  }],
})
