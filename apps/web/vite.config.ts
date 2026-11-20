import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const serverPort = process.env.SERVER_PORT ?? '3001';

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    host: true,
    proxy: {
      '/socket.io': { target: `http://localhost:${serverPort}`, ws: true },
      '/api': { target: `http://localhost:${serverPort}` },
    },
  },
  build:
    mode === 'standalone'
      ? {
          // Single-file, single-screen build (no server): see scripts/build-standalone.mjs
          outDir: 'dist-standalone',
          sourcemap: false,
          assetsInlineLimit: 100_000_000,
          cssCodeSplit: false,
          chunkSizeWarningLimit: 5000,
          rollupOptions: { output: { inlineDynamicImports: true } },
        }
      : { outDir: 'dist', sourcemap: true, chunkSizeWarningLimit: 1200 },
}));
