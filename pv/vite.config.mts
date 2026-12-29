import { defineConfig } from 'vite'

export default defineConfig({
  root: import.meta.dirname,
  base: './',
  logLevel: 'warn',
  build: { outDir: 'out/app', emptyOutDir: true, assetsInlineLimit: 0, chunkSizeWarningLimit: 2000 }
})
