import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function readRootAppVersion(): string {
  try {
    const versionFile = resolve(__dirname, '../../version.json');
    if (existsSync(versionFile)) {
      const parsed = JSON.parse(readFileSync(versionFile, 'utf-8'));
      if (parsed?.version) return String(parsed.version);
    }
  } catch {}
  return '0.3.0';
}

export default defineConfig({
  plugins: [react()],
  define: {
    __OPENSCRIPT_APP_VERSION__: JSON.stringify(readRootAppVersion()),
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.OPEN_SCRIPT_API_PROXY_TARGET || 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
});
