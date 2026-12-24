// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { api } from './client';
import { startEngine, type Reply } from './pyodide-engine';

// opt-in (npm run test:pyodide): downloads ~25 MB of pyodide packages and needs a python with the repo deps
const RUN = !!process.env.PYODIDE_TEST;
const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const REL_TOL = 1e-6; // same as scripts/gen_fixtures.py; observed wasm vs native drift ~1e-7

// posterior draws use Generator.multivariate_normal (svd); lapack builds return different singular-vector signs
// (linux x86 vs macos arm64 and wasm on the stable sample), so both runtimes get sign-canonical svd and the
// comparison means the same on every platform; the engine itself is not patched
const CANONICAL_SVD = `
import numpy as np
_svd = np.linalg.svd
def _canonical_svd(a, full_matrices=True, compute_uv=True, hermitian=False):
    r = _svd(a, full_matrices, compute_uv, hermitian)
    if not compute_uv or r[2].ndim != 2:
        return r
    u, s, vh = r
    f = np.sign(vh[np.arange(len(vh)), np.abs(vh).argmax(axis=1)])
    return type(r)(u * f, s, vh * f[:, None])
np.linalg.svd = _canonical_svd
`;

// native engine through the same api/core.handle, one call per request
function native(path: string, body = ''): Reply {
  const run = 'import json, sys\nfrom api.core import handle\ns, b = handle(sys.argv[1], sys.stdin.read())\nprint(json.dumps([s, b]))';
  const out = execFileSync(
    process.env.PYTHON ?? 'python3',
    ['-c', CANONICAL_SVD + run, path],
    { cwd: ROOT, input: body, encoding: 'utf8' },
  );
  const [status, json] = JSON.parse(out) as [number, string];
  return { status, body: json };
}

// structural equality, numbers within REL_TOL
function diffs(a: unknown, b: unknown, path = '$'): string[] {
  if (typeof a === 'number' && typeof b === 'number')
    return Math.abs(a - b) <= Math.max(REL_TOL * Math.max(Math.abs(a), Math.abs(b)), 1e-12) ? [] : [`${path}: ${a} != ${b}`];
  if (Array.isArray(a) && Array.isArray(b))
    return a.length !== b.length ? [`${path}: length ${a.length} != ${b.length}`] : a.flatMap((x, i) => diffs(x, b[i], `${path}[${i}]`));
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].flatMap((k) => diffs((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`));
  }
  return a === b ? [] : [`${path}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`];
}

describe.skipIf(!RUN)('pyodide engine matches native python', () => {
  let call: (path: string, body?: string) => Reply;
  beforeAll(async () => {
    call = await startEngine(undefined, CANONICAL_SVD);
  }, 180_000);

  it('build-time model and samples are identical to native Python and Pyodide', async () => {
    const endpoints = [['/api/model', api.model], ['/api/samples', api.samples]] as const;
    for (const [path, load] of endpoints) {
      const expected = JSON.parse(native(path).body);
      expect(await load()).toEqual(expected);
      expect(JSON.parse(call(path).body)).toEqual(expected);
    }
  });

  it.each(['stable', 'aki', 'hemodialysis'])('[REQ-067][REQ-069] estimate with V1 sensitivity for sample %s', (id) => {
    const sample = (JSON.parse(native('/api/samples').body) as { id: string; request: object }[]).find((s) => s.id === id)!;
    const body = JSON.stringify({ ...sample.request, options: { seed: 20240101, include_v1_sensitivity: true } });
    const t = performance.now();
    const got = call('/api/estimate', body);
    console.log(`pyodide estimate ${id}: ${(performance.now() - t).toFixed(0)} ms`);
    const want = native('/api/estimate', body);
    expect(got.status).toBe(200);
    expect(want.status).toBe(200);
    expect(JSON.parse(got.body).v1_sensitivity.alternative_auc24).toBeGreaterThan(0);
    expect(diffs(JSON.parse(got.body), JSON.parse(want.body))).toEqual([]);
  }, 15_000);

  it('[REQ-065] two-level log-linear AUC from a same-interval peak and trough', () => {
    const sample = (JSON.parse(native('/api/samples').body) as { id: string; request: object }[]).find((s) => s.id === 'stable')!;
    // both levels after the 5th dose (48 h): peak 1 h after infusion, trough before 60 h
    const levels = [
      { time: '2026-03-04T10:30:00Z', concentration_mg_l: 27.3 },
      { time: '2026-03-04T19:30:00Z', concentration_mg_l: 14.0 },
    ];
    const body = JSON.stringify({ ...sample.request, levels, options: { seed: 20240101, n_samples: 200 } });
    const got = JSON.parse(call('/api/estimate', body).body) as { two_level_auc: { auc24: number | null } };
    expect(got.two_level_auc.auc24).toBeGreaterThan(0);
    expect(diffs(got, JSON.parse(native('/api/estimate', body).body))).toEqual([]);
  }, 15_000);

  it('[REQ-070] explicit 48-hour no-dose and proposed-regimen forecast', () => {
    const sample = (JSON.parse(native('/api/samples').body) as { id: string; request: object }[]).find((s) => s.id === 'stable')!;
    const forecast = {
      start_time: '2026-03-04T11:00:00Z',
      proposed_regimen: {
        dose_mg: 1250,
        first_dose_time: '2026-03-04T11:00:00Z',
        interval_h: 12,
        infusion_duration_h: 1.5,
        number_of_doses: 4,
      },
    };
    const body = JSON.stringify({ ...sample.request, forecast, options: { seed: 20240101, n_samples: 200 } });
    const got = call('/api/estimate', body);
    const want = native('/api/estimate', body);
    expect(got.status).toBe(200);
    expect(want.status).toBe(200);
    const result = JSON.parse(got.body).forecast;
    expect(result.time_h.at(-1)).toBe(48);
    expect(result.proposed_regimen.auc_0_24.median).toBeGreaterThan(result.no_additional_doses.auc_0_24.median);
    expect(diffs(JSON.parse(got.body), JSON.parse(want.body))).toEqual([]);
  }, 15_000);

  it('rejects invalid input with the same 422 body', () => {
    const sample = (JSON.parse(native('/api/samples').body) as { request: { doses: { dose_mg: number }[] } }[])[0]!;
    // grams typed as mg, plus an unknown field and a reversed target range
    const bad = {
      ...sample.request,
      doses: sample.request.doses.map((d, i) => (i === 0 ? { ...d, dose_mg: 1.25 } : d)),
      options: { target_auc_low: 700, target_auc_high: 500, extra: 1 },
    };
    const swapped = { ...sample.request, options: { target_auc_low: 700, target_auc_high: 500 } };
    for (const body of [bad, swapped].map((b) => JSON.stringify(b))) {
      const got = call('/api/estimate', body);
      expect(got.status).toBe(422);
      expect(JSON.parse(got.body)).toEqual(JSON.parse(native('/api/estimate', body).body));
    }
  }, 15_000);
});
