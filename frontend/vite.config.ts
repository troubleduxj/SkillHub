import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8787',
        changeOrigin: true,
      },
      '/docs': {
        target: 'http://localhost:8787',
        changeOrigin: true,
      },
      '/openapi.json': {
        target: 'http://localhost:8787',
        changeOrigin: true,
      },
    },
  },
});
