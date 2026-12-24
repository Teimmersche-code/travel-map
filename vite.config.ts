import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import { VitePWA } from 'vite-plugin-pwa'
import { precacheGlyphs, spriteFiles } from './src/map/basemap-assets.ts'
import { mapsOrigin, mapsProxy } from './src/offline/maps-site.ts'

const localServer = { port: 5173, strictPort: true }
const rules = readFileSync(new URL('./firestore.rules', import.meta.url), 'utf8')
const creators = rules.match(/function tripCreators\(\)\s*\{\s*return (\[[^\]]+\])/)
if (!creators) throw new Error('Trip creator list is missing from firestore.rules')
const appIcons = [192, 512].map(size => ({
  src: `/icon-${size}.png`,
  sizes: `${size}x${size}`,
  type: 'image/png',
}))

export default defineConfig({
  define: { __TRIP_CREATORS__: JSON.stringify(JSON.parse(creators[1])) },
  server: { ...localServer, proxy: {
    [mapsProxy]: { target: mapsOrigin, changeOrigin: true, rewrite: path => '/' + path.slice(mapsProxy.length) },
  } },
  preview: localServer,
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        id: '/',
        name: 'GuideMap',
        short_name: 'GuideMap',
        lang: 'zh-Hant',
        start_url: '/',
        display: 'standalone',
        theme_color: '#f4f3ef',
        background_color: '#f4f3ef',
        icons: appIcons,
      },
      workbox: {
        cleanupOutdatedCaches: true,
        globPatterns: [
          'index.html',
          'assets/*.{js,css}',
          'avatars/*.webp',
          'registerSW.js',
          // VitePWA adds the generated manifest and its icons.
          ...precacheGlyphs,
          ...spriteFiles,
        ],
        globIgnores: ['**/chinese-*.js'],
        navigateFallbackDenylist: [/^\/__\//, /^\/tiles\//],
        runtimeCaching: [{
          urlPattern: ({ sameOrigin, url }) => sameOrigin &&
            url.pathname.startsWith('/basemap/fonts/') && url.pathname.endsWith('.pbf'),
          handler: 'CacheFirst',
          options: {
            cacheName: 'basemap-glyphs-v1',
            expiration: { maxEntries: 32 },
            cacheableResponse: { statuses: [200] },
          },
        }],
      },
    }),
  ],
})
