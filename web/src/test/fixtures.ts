import type { EstimateResponse, ModelInfo, SamplePatient } from '@/api/client';
import estimate from '@/__fixtures__/estimate_stable.json';
import model from '@/__fixtures__/model.json';
import samples from '@/__fixtures__/samples.json';
import { vi } from 'vitest';

// fake fixtures, schema-conformant
export const fx = {
  estimate: estimate as unknown as EstimateResponse,
  model: model as unknown as ModelInfo,
  samples: samples as unknown as SamplePatient[],
};

type Handler = (body: unknown) => { status?: number; json: unknown };

export function mockApi(estimateHandler: Handler = () => ({ json: fx.estimate })) {
  const calls: { url: string; body: unknown }[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, body });
    const r = url.endsWith('/api/model')
      ? { json: fx.model }
      : url.endsWith('/api/samples')
        ? { json: fx.samples }
        : url.endsWith('/api/estimate')
          ? estimateHandler(body)
          : { status: 404, json: {} };
    const status = r.status ?? 200;
    return new Response(JSON.stringify(r.json), { status, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}
