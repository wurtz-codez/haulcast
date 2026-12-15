import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vitest/config'
import path from 'node:path'

// https://vite.dev/config/
export default defineConfig({
  server: {
    proxy: {
      '/api/v1/': { target: 'http://127.0.0.1:8000', changeOrigin: true },
    },
  },
  plugins: [react(), tailwindcss()],
  // public/ contains only the development MSW worker. App assets are bundled from src.
  build: { copyPublicDir: false },
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  test: {
    env: { VITE_API_BASE_URL: '/api/v1', VITE_USE_MOCKS: 'true' },
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    globals: true,
  },
})
