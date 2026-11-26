import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The version shown in the app and compared with /api/health after a deploy.
const version = process.env.BALTO_VERSION ?? 'dev';

export default defineConfig({
  plugins: [react()],
  define: { __BALTO_VERSION__: JSON.stringify(version) },
  build: { outDir: 'dist', sourcemap: true },
  server: {
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:5005', '/avatars': 'http://127.0.0.1:5005' },
  },
});
