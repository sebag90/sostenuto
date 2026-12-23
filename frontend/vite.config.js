import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: { outDir: '../static', emptyOutDir: true },
  server: {
    host: '0.0.0.0',
    proxy: { '/api': process.env.VITE_API_PROXY || 'http://localhost:8000' },
  },
});
