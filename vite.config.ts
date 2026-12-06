import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react()],
  test: {
    // Node 20 lacks Map.groupBy; Vitest 5 can throw while formatting failures.
    setupFiles: ['./src/test-setup.ts'],
    globalSetup: ['./src/test-global-setup.ts'],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
            return 'vendor-react';
          }
          if (id.includes('src/data/breadboard-geometry.json') || id.includes('src/data/connector-geometry.json')) {
            return 'vendor-geometry';
          }
        },
      },
    },
  },
})
