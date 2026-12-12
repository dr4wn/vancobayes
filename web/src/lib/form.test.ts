import { describe, expect, it } from 'vitest';
import { fx } from '@/test/fixtures';
import { fromRequest, initialForm, locKey, repeatLastDose, toRequest } from './form';
import { isoToLocal, localToIso } from './time';

describe('form mapping', () => {
  it('[REQ-029] converts datetime-local to ISO 8601 with local offset and back', () => {
    const iso = localToIso('2026-12-10T08:00');
    expect(iso).toMatch(/^2026-12-10T08:00:00[+-]\d{2}:\d{2}$/);
    expect(isoToLocal(iso)).toBe('2026-12-10T08:00');
  });

  it('[REQ-036] sample request survives form round trip', () => {
    const req = fx.samples[1]!.request;
    const out = toRequest(fromRequest(req)).request!;
    expect(out.patient).toMatchObject({ ...req.patient, scr_measured_at: expect.any(String) });
    expect(out.doses.map((d) => Date.parse(d.start_time))).toEqual(req.doses.map((d) => Date.parse(d.start_time)));
    expect(out.levels).toHaveLength(req.levels!.length);
  });

  it('[REQ-034][REQ-005] empty form yields loc-style errors and never defaults dialysis', () => {
    const r = toRequest(initialForm());
    expect(r.request).toBeNull();
    expect(r.errors.map((e) => locKey(e.loc))).toContain('patient.on_hemodialysis');
    expect(r.errors.map((e) => locKey(e.loc))).toContain('doses.0.dose_mg');
  });

  it('[REQ-029] repeat last dose defaults to a 12 h interval for a single dose', () => {
    const f = initialForm();
    f.doses[0] = { ...f.doses[0]!, start_time: '2026-12-10T08:00', dose_mg: '1000' };
    expect(repeatLastDose(f.doses)).toMatchObject({ start_time: '2026-12-10T20:00', dose_mg: '1000' });
  });
});
