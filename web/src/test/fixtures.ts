import type { EstimateResponse, ModelInfo, SamplePatient } from '@/api/client';
import aki from '@/__fixtures__/estimate_aki.json';
import hemodialysis from '@/__fixtures__/estimate_hemodialysis.json';
import stable from '@/__fixtures__/estimate_stable.json';
import model from '@/__fixtures__/model.json';
import samples from '@/__fixtures__/samples.json';
import { vi } from 'vitest';

// real api output, regenerate with: python scripts/gen_fixtures.py
const estimates = {
  stable: stable as unknown as EstimateResponse,
  aki: aki as unknown as EstimateResponse,
  hemodialysis: hemodialysis as unknown as EstimateResponse,
};

export const forecastFixture: NonNullable<EstimateResponse['forecast']> = {
  start_time: '2026-03-04T10:30:00+00:00',
  time_h: [0, 24, 48],
  recorded_doses: [
    { dose_mg: 1250, start_time: '2026-03-03T10:00:00+00:00', infusion_duration_h: 1.5 },
    { dose_mg: 1250, start_time: '2026-03-03T22:00:00+00:00', infusion_duration_h: 1.5 },
  ],
  no_additional_doses: {
    concentration_median: [14, 5, 2],
    concentration_p05: [11, 3, 1],
    concentration_p95: [18, 8, 4],
    auc_0_24: { median: 180, p05: 140, p95: 230 },
    auc_0_48: { median: 250, p05: 190, p95: 330 },
  },
  proposed_regimen: {
    dose_mg: 1250,
    first_dose_time: '2026-03-04T10:30:00+00:00',
    interval_h: 12,
    infusion_duration_h: 1.5,
    number_of_doses: 4,
    dose_start_times: [
      '2026-03-04T10:30:00+00:00',
      '2026-03-04T22:30:00+00:00',
      '2026-03-05T10:30:00+00:00',
      '2026-03-05T22:30:00+00:00',
    ],
    concentration_median: [14, 22, 20],
    concentration_p05: [11, 17, 15],
    concentration_p95: [18, 29, 27],
    auc_0_24: { median: 520, p05: 410, p95: 660 },
    auc_0_48: { median: 1050, p05: 820, p95: 1340 },
  },
};

export const fx = {
  estimate: estimates.stable,
  estimates,
  model: model as unknown as ModelInfo,
  samples: samples as unknown as SamplePatient[],
};

// deep copy of real fixture with fields overridden, for states the engine does not produce for samples
export const withOverrides = (base: EstimateResponse, patch: Partial<EstimateResponse>): EstimateResponse => ({
  ...structuredClone(base),
  ...patch,
});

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
