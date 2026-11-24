import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        id: '/',
        name: '旅遊地圖技術驗證',
        short_name: '地圖驗證',
        lang: 'zh-Hant',
        start_url: '/',
        display: 'standalone',
        theme_color: '#25473f',
        background_color: '#ffffff',
        icons: [192, 512].map(size => ({
          src: '/icon-' + size + '.png', sizes: size + 'x' + size, type: 'image/png'
        }))
      },
      workbox: {
        globPatterns: ['**/*.{html,js,css,png,json,pbf,webmanifest}'],
        globIgnores: ['tiles/**', '**/*.pmtiles'],
        navigateFallbackDenylist: [/^\/__\//, /^\/tiles\//]
      }
    })
  ]
})
