import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// ARKFLIX_WEB_BASE: "/" (hospedagem própria) ou "/app/" (servido pelo arkflix-server).
const base = process.env.ARKFLIX_WEB_BASE || '/'

export default defineConfig({
  base,
  plugins: [react(), tailwindcss()],
  build: { outDir: 'dist', emptyOutDir: true },
  test: { environment: 'node', exclude: ['e2e/**', 'node_modules/**'] },
})
