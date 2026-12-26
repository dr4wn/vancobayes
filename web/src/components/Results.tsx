import { CircleAlert, Info, OctagonAlert, RefreshCw, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import type { EstimateResponse, Recommendation, Warning } from '@/api/client';
import { ChartLegend, ConcChart } from './ConcChart';
import { ProbabilityBar } from './ProbabilityBar';
import { RegimenTable } from './RegimenTable';
import { Badge } from './ui/badge';
import { Card } from './ui/card';
import { cn, fmt, pct, probabilityText } from '@/lib/utils';

const SEVERITY = {
  critical: { icon: OctagonAlert, label: 'Critical', box: 'border-danger-border bg-danger-soft', text: 'text-danger' },
  warning: { icon: TriangleAlert, label: 'Warning', box: 'border-warn-border bg-warn-soft', text: 'text-warn' },
  info: { icon: Info, label: 'Info', box: 'border-info-border bg-info-soft', text: 'text-info' },
} as const;
const ORDER = { critical: 0, warning: 1, info: 2 } as const;

export function Warnings({ warnings }: { warnings: Warning[] }) {
  if (!warnings.length) return null;
  const sorted = [...warnings].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  return (
    <section aria-labelledby="warnings-h">
      <h3 id="warnings-h" className="sr-only">
        Warnings
      </h3>
      <ul className="space-y-2">
        {sorted.map((w, i) => {
          const s = SEVERITY[w.severity];
          return (
            <li
              key={`${w.code}-${i}`}
              className={cn('flex items-start gap-2.5 rounded-md border px-3 py-2.5 text-[13px]', s.box)}
              data-severity={w.severity}
            >
              <s.icon className={cn('mt-px size-4 shrink-0', s.text)} aria-hidden />
              <p className="min-w-0 text-foreground wrap-anywhere">
                <span className={cn('font-semibold', s.text)}>{s.label}:</span> {w.message}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Metric({ label, value, unit, sub, testId }: { label: string; value: string; unit: string; sub?: ReactNode; testId: string }) {
  return (
    <Card className="px-4 py-3.5" data-testid={testId}>
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-1 tabular-nums">
        <span className="text-[22px] font-semibold leading-none tracking-tight">{value}</span>
        <span className="text-xs text-muted-foreground">{unit}</span>
      </div>
      {sub && <div className="mt-1.5 text-xs tabular-nums text-muted-foreground">{sub}</div>}
    </Card>
  );
}

const BASIS = { actual: 'actual', ideal: 'ideal', adjusted: 'adjusted' } as const;

export function Results({
  res,
  forecast = null,
  loading,
  outdated,
  onPrefill,
}: {
  res: EstimateResponse;
  forecast?: NonNullable<EstimateResponse['forecast']> | null;
  loading: boolean;
  outdated: boolean;
  onPrefill?: (row: Recommendation) => void;
}) {
  const param = (n: string) => res.parameters.find((p) => p.name === n);
  const cl = param('CL');
  const v1 = param('V1');
  const hl = param('half_life');
  const cr = res.current_regimen;
  const ci = (p?: { p05: number; p95: number }, d = 1) => (p ? `90% CI ${fmt(p.p05, d)}–${fmt(p.p95, d)}` : undefined);
  const nLevels = res.observations.length;
  const tl = res.two_level_auc;

  const unreliable = res.warnings.some((w) => w.code === 'numerical_issue' && w.severity === 'critical');
  return (
    <div className={cn('space-y-5 transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="results-h" className="text-[15px] font-semibold tracking-tight">
          Results
        </h2>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="accent">
            {res.method === 'map' ? `MAP Bayesian · ${nLevels} level${nLevels === 1 ? '' : 's'}` : 'Prior only · no levels'}
          </Badge>
          <Badge data-testid="dialysis-status">Hemodialysis: {res.on_hemodialysis ? 'yes' : 'no'}</Badge>
          <Badge>Model {res.model_id}</Badge>
        </div>
      </div>

      {outdated && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-md border border-dashed px-3 py-2 text-[13px] text-muted-foreground"
          data-testid="outdated"
        >
          <RefreshCw className="size-4 shrink-0" aria-hidden />
          Inputs changed since this estimate. Select Estimate to update the results.
        </p>
      )}

      <Warnings warnings={res.warnings} />

      <section aria-label="Key estimates" className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
        <Metric
          testId="metric-auc"
          label="AUC24, steady state"
          value={fmt(cr.auc24_ss.median, 0)}
          unit="mg·h/L"
          sub={
            <>
              <div>
                90% CI {fmt(cr.auc24_ss.p05, 0)}–{fmt(cr.auc24_ss.p95, 0)}
              </div>
              <div>{unreliable ? 'Unreliable estimate' : `PTA ${probabilityText(cr.pta)}`}</div>
            </>
          }
        />
        <Metric testId="metric-cl" label="Clearance (CL)" value={fmt(cl?.median)} unit="L/h" sub={ci(cl)} />
        <Metric testId="metric-vd" label="Vd (V1, central)" value={fmt(v1?.median)} unit="L" sub={ci(v1)} />
        <Metric testId="metric-hl" label="Terminal half-life" value={fmt(hl?.median)} unit="h" sub={ci(hl)} />
        <Metric
          testId="metric-crcl"
          label="CrCl (Cockcroft-Gault)"
          value={fmt(res.crcl.crcl_ml_min, 0)}
          unit="mL/min"
          sub={
            <>
              <div>
                {BASIS[res.crcl.weight_basis]} weight {fmt(res.crcl.weight_used_kg)} kg
              </div>
              {res.crcl.crcl_model_ml_min !== res.crcl.crcl_ml_min && <div>model input {fmt(res.crcl.crcl_model_ml_min, 0)}</div>}
            </>
          }
        />
      </section>

      {tl && (
        <p className="-mt-2 text-xs text-muted-foreground tabular-nums" data-testid="two-level-auc">
          Two-level log-linear AUC24 (second opinion):{' '}
          {tl.auc24 != null && tl.relative_difference != null ? (
            <>
              <span className="font-medium text-foreground">{fmt(tl.auc24, 0)} mg·h/L</span>,{' '}
              {tl.relative_difference >= 0 ? '+' : '−'}
              {pct(Math.abs(tl.relative_difference))} vs Bayesian
            </>
          ) : (
            `not computed, ${tl.reason ?? 'not applicable'}.`
          )}
        </p>
      )}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-5 py-3">
          <h3 className="text-[13px] font-semibold">Concentration–time</h3>
          <ChartLegend forecast={forecast != null} />
        </div>
        <div className="px-3 pt-4 pb-2">
          <ConcChart res={res} forecast={forecast} />
        </div>
      </Card>

      <div className="grid gap-3 xl:grid-cols-2">
        <Card className="px-5 py-4" data-testid="current-regimen">
          <h3 className="text-xs font-medium text-muted-foreground">Current regimen</h3>
          <p className="mt-1.5 text-sm font-medium tabular-nums">
            {cr.dose_mg.toLocaleString('en-US')} mg q{cr.interval_h}h over {cr.infusion_duration_h} h
          </p>
          <dl className="mt-2 grid grid-cols-3 gap-2 text-xs tabular-nums">
            {(
              [
                ['AUC24,ss', fmt(cr.auc24_ss.median, 0)],
                ['Peak', `${fmt(cr.peak_ss_mg_l)} mg/L`],
                ['Trough', `${fmt(cr.trough_ss_mg_l)} mg/L`],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="mt-0.5 font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          {unreliable ? (
            <p className="mt-3 text-xs">Target probabilities: <span>n/a</span></p>
          ) : (
            <div className="mt-3 border-t pt-3 text-xs" data-testid="current-probabilities">
              <p className="font-medium">AUC24/MIC target {res.target.auc_low}–{res.target.auc_high}</p>
              <ProbabilityBar regimen={cr} />
              <dl className="mt-2 grid grid-cols-3 gap-1 tabular-nums">
                <div><dt>Below</dt><dd>{probabilityText(cr.p_below_target)}</dd></div>
                <div className="text-center font-medium"><dt>Within (PTA)</dt><dd>{probabilityText(cr.pta)}</dd></div>
                <div className="text-right"><dt>Above</dt><dd>{probabilityText(cr.p_above_target)}</dd></div>
              </dl>
            </div>
          )}
        </Card>
        <Card className="px-5 py-4" data-testid="loading-dose">
          <h3 className="text-xs font-medium text-muted-foreground">Loading dose suggestion</h3>
          <p className="mt-1.5 text-sm font-medium tabular-nums">
            {res.loading_dose.dose_mg.toLocaleString('en-US')} mg{' '}
            <span className="font-normal text-muted-foreground">({fmt(res.loading_dose.mg_per_kg, 0)} mg/kg)</span>
          </p>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{res.loading_dose.rationale}</p>
        </Card>
      </div>

      <Card>
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b px-5 py-3">
          <h3 className="text-[13px] font-semibold">Regimen options</h3>
          <p className="text-xs text-muted-foreground">
            Below, within (PTA) and above are fractions of {res.method === 'prior' ? 'prior' : 'posterior'} draws
            for steady-state AUC24/MIC. PTA includes both limits ({res.target.auc_low}–{res.target.auc_high}).
            Percentages may differ from 100% in total due to rounding.
          </p>
        </div>
        {res.recommendations.length && !unreliable ? (
          <RegimenTable
            key={`${res.provenance.request_sha256}-${!!onPrefill && !loading && !outdated}`}
            rows={res.recommendations}
            target={res.target}
            current={onPrefill && !loading && !outdated ? cr : undefined}
            onPrefill={onPrefill}
          />
        ) : (
          <p className="flex items-center gap-2 px-5 py-4 text-[13px] text-muted-foreground">
            <CircleAlert className="size-4" aria-hidden />
            {unreliable
              ? 'Recommendations withheld: the estimate is unreliable. See warnings above.'
              : 'No practical regimen reaches the target.'}
          </p>
        )}
      </Card>

      <Card className="px-5 py-4" data-testid="provenance">
        <h3 className="text-[13px] font-semibold">Estimate provenance</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          These identifiers record the calculation; exact reproduction also requires the same software environment.
        </p>
        <dl className="mt-3 grid gap-x-5 gap-y-2 text-xs sm:grid-cols-2">
          {(
            [
              ['Version', res.provenance.app_version],
              ['Build', res.provenance.git_sha],
              ['Model SHA-256', res.provenance.model_sha256],
              ['Request SHA-256', res.provenance.request_sha256],
              ['Seed', String(res.provenance.seed)],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className={label.includes('SHA-256') ? 'sm:col-span-2' : undefined}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="mt-0.5 font-mono text-[11px] tabular-nums wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}
