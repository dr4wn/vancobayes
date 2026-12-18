import { PYODIDE_CDN, startEngine } from './pyodide-engine';

export type Request = { id: number; path: string; body?: string };

const engine = startEngine(PYODIDE_CDN);

self.onmessage = async ({ data: { id, path, body } }: MessageEvent<Request>) => {
  try {
    self.postMessage({ id, ...(await engine)(path, body) });
  } catch (e) {
    self.postMessage({ id, error: e instanceof Error ? e.message : String(e) });
  }
};
