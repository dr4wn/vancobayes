import { useState } from 'react';
import { api, type EstimateRequest, type EstimateResponse } from '@/api/client';
import { fmt } from '@/lib/utils';
import { Button } from './ui/button';

type Comparison = NonNullable<EstimateResponse['v1_sensitivity']>;

export function V1Sensitivity({ request }: { request: EstimateRequest }) {
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  async function compare() {
    setLoading(true);
    setFailed(false);
    try {
      const res = await api.estimate({ ...request, options: { ...request.options, include_v1_sensitivity: true } });
      if (res.v1_sensitivity) setComparison(res.v1_sensitivity);
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }
  const delta = comparison ? comparison.alternative_auc24 - comparison.baseline_auc24 : 0;
  return (
    <section aria-label="V1 sensitivity" className="mb-4 rounded-md border bg-background px-4 py-3 text-sm">
      {comparison ? (
        <div role="status" className="space-y-1">
          <h3 className="font-semibold">Central volume (V1) sensitivity</h3>
          <p>Steady-state AUC24 with baseline V1 of {fmt(comparison.baseline_v1_l)} L: {fmt(comparison.baseline_auc24)} mg·h/L.</p>
          <p>With alternative V1 of {fmt(comparison.alternative_v1_l)} L: {fmt(comparison.alternative_auc24)} mg·h/L
            {' '}({delta > 0 ? '+' : ''}{fmt(delta)} mg·h/L from baseline).</p>
          <p>Both V1 values are unverified. The comparison holds the patient inputs, other model assumptions and sampling seed fixed.</p>
        </div>
      ) : (
        <>
          <Button disabled={loading} onClick={compare}>{loading ? 'Comparing V1 assumptions…' : 'Compare V1 assumptions'}</Button>
          {failed && <p role="alert">The V1 comparison is unavailable. Select Compare V1 assumptions to retry.</p>}
        </>
      )}
    </section>
  );
}
