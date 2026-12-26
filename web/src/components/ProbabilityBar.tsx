import type { EstimateResponse } from '@/api/client';

type Probabilities = Pick<EstimateResponse['current_regimen'], 'p_below_target' | 'pta' | 'p_above_target'>;

export function ProbabilityBar({ regimen }: { regimen: Probabilities }) {
  return (
    <div aria-hidden="true" className="mt-2 flex h-2 overflow-hidden rounded-full ring-1 ring-border">
      <div className="bg-muted-foreground/40" style={{ width: `${regimen.p_below_target * 100}%` }} />
      <div className="bg-accent" style={{ width: `${regimen.pta * 100}%` }} />
      <div className="bg-foreground" style={{ width: `${regimen.p_above_target * 100}%` }} />
    </div>
  );
}
