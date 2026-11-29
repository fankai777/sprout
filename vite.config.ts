import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  // Formatters briefly truncate files on Windows. Wait for a stable write before
  // transforming, so a reload cannot receive a cached empty ES module.
  server: {
    // Middleware-mode Vite uses a separate socket. Give side-by-side demo instances distinct ports.
    ws: { port: 20000 + (Number(process.env.PORT || 3000) % 20000) },
    watch: { awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 50 } },
  },
});
