import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API = process.env.VITE_API_PROXY || 'http://localhost:3001';

// Version för bygget: commit från git (eller COMMIT_SHA) och byggtid.
// Visas i appen och i /api/health så att det syns vilken version som körs.
function gitSha() {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null;
  } catch {
    return process.env.COMMIT_SHA?.slice(0, 7) || null;
  }
}
const VERSION = { sha: gitSha(), builtAt: new Date().toISOString() };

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
