import { defineConfig } from 'vite'

const localServer = { port: 5173, strictPort: true }

export default defineConfig({
  server: localServer,
  preview: localServer,
})
