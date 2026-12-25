import { LineChart } from 'lucide-react';
import type { SamplePatient } from '@/api/client';
import { SampleMenu } from './SampleMenu';

export function EmptyState({ samples, onSample }: { samples: SamplePatient[] | null; onSample: (s: SamplePatient) => void }) {
  return (
    <div className="flex min-h-[520px] flex-col items-center justify-center rounded-lg border border-dashed px-8 py-16 text-center">
      <div className="flex size-10 items-center justify-center rounded-lg border bg-surface text-muted-foreground">
        <LineChart className="size-5" aria-hidden />
      </div>
      <h2 id="results-h" className="mt-4 text-[15px] font-semibold tracking-tight">
        No estimate yet
      </h2>
      <p className="mt-2 max-w-md text-[13px] leading-relaxed text-muted-foreground">
        Enter patient covariates, the dosing history and any measured vancomycin levels, then select Estimate. Results show the individual
        AUC24, a concentration-time curve with its 90% interval and ranked regimen options.
      </p>
      <div className="mt-6">
        <SampleMenu samples={samples} onSelect={onSample} variant="primary" align="center" />
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Explore ten synthetic cases, from a delayed dose to hemodialysis.</p>
    </div>
  );
}
