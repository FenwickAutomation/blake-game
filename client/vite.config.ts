import { defineConfig } from 'vite';
import path from 'node:path';

export default defineConfig({
  root: path.resolve(__dirname),
  publicDir: path.resolve(__dirname, '../assets'),
  server: { port: 5173, proxy: { '/ws': { target: 'ws://localhost:3000', ws: true }, '/health': 'http://localhost:3000' } },
  build: { outDir: '../dist/client', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 1500 },
});
