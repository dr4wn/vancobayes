/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// other agents run the api on other ports
const API = process.env.VITE_API_PROXY ?? 'http://localhost:8000';

function checkoutGitSha() {
  const configured = process.env.VANCOBAYES_GIT_SHA?.trim().toLowerCase();
  if (configured && /^[0-9a-f]{40}$/.test(configured)) return configured;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      encoding: 'utf8',
    }).trim();
  } catch {
    return 'unknown';
  }
}

const buildGitSha = checkoutGitSha();

// The demo can show model and sample data before downloading the Python runtime.
const demoData = process.env.VITE_TRANSPORT === 'pyodide'
  ? execFileSync(process.env.PYTHON ?? 'python3', [
      '-c',
      'import json; from api.core import model_info, SAMPLES; print(json.dumps({"model": model_info(), "samples": SAMPLES}, allow_nan=False))',
    ], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8' })
  : 'null';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __DEMO_DATA__: demoData, __GIT_SHA__: JSON.stringify(buildGitSha) },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: { chunkSizeWarningLimit: 1000 },
  server: { proxy: { '/api': { target: API, changeOrigin: false } } },
  preview: { proxy: { '/api': { target: API, changeOrigin: false } } },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
  },
});
