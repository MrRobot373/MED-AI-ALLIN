import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    tailwindcss(),
    react(),
  ],
  build: {
    chunkSizeWarningLimit: 1500,
  },
  server: {
    port: 5175,
    host: true,
    proxy: {
      '/storage': {
        target: 'http://127.0.0.1:8001',
        changeOrigin: true,
      },
      '/api': {
        target: 'http://127.0.0.1:8001',
        changeOrigin: true,
      },
    },
    watch: {
      ignored: [
        '**/backend/**',
        '**/Test_Images/**',
        '**/Sample reports/**',
        '**/selected_test_images/**',
        '**/.agents/**',
        '**/.cache/**',
        '**/dist/**',
        '**/.venv/**',
      ],
    },
  },
})
