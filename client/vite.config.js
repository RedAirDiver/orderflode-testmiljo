import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { buildInfo } from '../scripts/version.mjs';

const API = process.env.VITE_API_PROXY || 'http://localhost:3001';

// Byggnummer, commit och byggtid. Visas i appen och i /api/health.
const VERSION = { ...buildInfo(), builtAt: new Date().toISOString() };

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'version-file',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify(VERSION) });
      },
    },
  ],
  define: { __APP_VERSION__: JSON.stringify(VERSION) },
  server: {
    port: 5173,
    proxy: { '/api': API, '/samples': API },
  },
});
