import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // Keep these prefixes aligned with src/services/api.ts and the FastAPI routes.
      '^/api/v1/(machines|summary|timeseries|anomalies)(/|\\?|$)': {
        target: 'http://localhost:8002',
        changeOrigin: true,
      },
      '^/api/v1/health(\\?|$)': {
        target: 'http://localhost:8002',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/v1\/health/, '/health'),
      },
      '^/api/v1/alerts(/|\\?|$)': {
        target: 'http://localhost:8003',
        changeOrigin: true,
      },
      '^/api/v1/(models|training|inference)(/|\\?|$)': {
        target: 'http://localhost:8004',
        changeOrigin: true,
      },
    },
  },
});
