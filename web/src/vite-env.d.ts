/// <reference types="vite/client" />

interface ImportMetaEnv {
  // build-time transport, see src/api/client.ts
  readonly VITE_TRANSPORT?: 'http' | 'pyodide';
}
