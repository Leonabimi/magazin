import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react-swc'

// VITE_API_URL points the client at the backend (default http://localhost:3001).
// A /api proxy is also provided for same-origin setups.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: process.env.VITE_API_URL || 'http://localhost:3001',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ''),
      },
    },
  },
})
