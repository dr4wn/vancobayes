import type { Reply } from './pyodide-engine';
import type { Request as WorkerRequest } from './pyodide.worker';
import type { components } from './schema';

type S = components['schemas'];
export type EstimateRequest = S['EstimateRequest'];
export type EstimateResponse = S['EstimateResponse'];
export type ModelInfo = S['ModelInfo'];
export type SamplePatient = S['SamplePatient'];
export type ValidationError = S['ValidationErrorResponse']['detail'][number];
export type Warning = S['Warning'];
export type Recommendation = S['Recommendation'];

declare const __DEMO_DATA__: { model: ModelInfo; samples: SamplePatient[] } | null;

export class ApiValidationError extends Error {
  constructor(public detail: ValidationError[]) {
    super('validation error');
  }
}

// build-time transport: http api (default) or the engine in a pyodide web worker (static demo build)
export const STATIC_DEMO = import.meta.env.VITE_TRANSPORT === 'pyodide';

let worker: Worker | undefined;
let lastId = 0;
const pending = new Map<number, { resolve: (r: Response) => void; reject: (e: Error) => void }>();

function resetWorker(error: Error) {
  worker?.terminate();
  worker = undefined;
  pending.forEach(({ reject }) => reject(error));
  pending.clear();
}

// fetch stand-in: api/core.py answers in the worker with the server's status codes and json bodies
function workerFetch(path: string, body?: string): Promise<Response> {
  if (!worker) {
    worker = new Worker(new URL('./pyodide.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<{ id: number; error?: string } & Reply>) => {
      if (data.error !== undefined) {
        resetWorker(new Error(`In-browser engine failed: ${data.error}`));
        return;
      }
      const p = pending.get(data.id);
      pending.delete(data.id);
      p?.resolve(new Response(data.body, { status: data.status, headers: { 'Content-Type': 'application/json' } }));
    };
    worker.onerror = (e) => resetWorker(new Error(`In-browser engine failed to start: ${e.message}`));
  }
  const msg: WorkerRequest = { id: ++lastId, path, body };
  return new Promise((resolve, reject) => {
    pending.set(msg.id, { resolve, reject });
    worker!.postMessage(msg);
  });
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = STATIC_DEMO
    ? await workerFetch(path, init?.body as string | undefined)
    : await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...init });
  if (res.status === 422) {
    const body = (await res.json()) as { detail?: ValidationError[] | string };
    // fastapi may send string detail for non-field errors
    throw new ApiValidationError(
      Array.isArray(body.detail) ? body.detail : [{ loc: ['body'], msg: String(body.detail ?? 'Invalid input'), type: 'value_error' }],
    );
  }
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`.trim());
  return (await res.json()) as T;
}

export const api = {
  model: async () => __DEMO_DATA__?.model ?? request<ModelInfo>('/api/model'),
  samples: async () => __DEMO_DATA__?.samples ?? request<SamplePatient[]>('/api/samples'),
  estimate: (body: EstimateRequest) => request<EstimateResponse>('/api/estimate', { method: 'POST', body: JSON.stringify(body) }),
};
