import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

const server = 'http://127.0.0.1:4000'
const publicOrigin = process.env.REKINDLEMUD_PUBLIC_ORIGIN

export default defineConfig({
  root: 'web',
  define: {
    'import.meta.env.PUBLIC_ORIGIN': JSON.stringify(publicOrigin ? new URL(publicOrigin).origin : ''),
  },
  plugins: [{
    name: 'license-files',
    apply: 'build',
    generateBundle() {
      for (const file of ['LICENSE', 'NOTICE']) {
        const source = readFileSync(new URL(file, import.meta.url))
        this.emitFile({ type: 'asset', fileName: `${file}.txt`, source })
      }
    },
  }],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.endsWith('/three.core.js')) return 'three-core'
          if (id.endsWith('/three.webgpu.js')) return 'three-webgpu'
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    proxy: { '/api': server, '/healthz': server, '^/admin$': server, '/ws': { target: server, ws: true } },
  },
})
