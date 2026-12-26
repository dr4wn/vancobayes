import type { EstimateResponse, Recommendation } from '@/api/client';
import { ProbabilityBar } from './ProbabilityBar';
import { fmt, probabilityText } from '@/lib/utils';

type Current = EstimateResponse['current_regimen'];
type Target = EstimateResponse['target'];
type Exposure = Recommendation['auc24'];

export function exposureBand(target: Target) {
  const scale = (bound: number) => Number((bound * target.mic_mg_l).toPrecision(12));
  return { low: scale(target.auc_low), high: scale(target.auc_high) };
}

function signed(n: number) {
  return (n > 0 ? '+' : '') + fmt(n, 1);
}

function change(value: number | undefined, baseline: number | undefined, probability: boolean) {
  if (value == null || baseline == null) return '–';
  const delta = value - baseline;
  const absolute = probability ? `${signed(delta * 100)} pp` : signed(delta);
  return baseline === 0 ? absolute : `${absolute} (${signed(delta / baseline * 100)}%)`;
}

type Column = {
  title: string;
  schedule: string;
  auc: Exposure;
  regimen: Current | Recommendation;
};

function IntervalPlot({ columns, target }: { columns: Column[]; target: Target }) {
  const { low, high } = exposureBand(target);
  const max = Math.ceil(Math.max(high, ...columns.map((c) => c.auc.p95)) / 100) * 100;
  const pos = (n: number) => `${100 * n / max}%`;
  return (
    <figure className="border-b px-4 py-4 text-xs tabular-nums">
      <figcaption className="mb-3">
        <strong>Steady-state AUC24</strong> (mg·h/L)
        <span className="mt-1 block text-muted-foreground">
          Dot = median · Line = 90% interval · Shaded target = {low}–{high} at MIC {target.mic_mg_l} mg/L
        </span>
      </figcaption>
      <div aria-hidden="true" className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 pr-1">
        {columns.map(({ title, schedule, auc }) => (
          <div key={title} className="contents">
            <span className="self-center font-medium">
              {title}
              <span className="block text-[11px] font-normal text-muted-foreground">{schedule}</span>
            </span>
            <div className="relative h-11 border-b">
              <div className="absolute inset-y-0 border-x border-dashed border-accent bg-accent/10"
                style={{ left: pos(low), width: pos(high - low) }} />
              <div className="absolute top-1/2 h-2 -translate-y-1/2 border-x border-foreground"
                style={{ left: pos(auc.p05), width: pos(auc.p95 - auc.p05) }}>
                <div className="absolute top-1/2 w-full border-t-2 border-foreground" />
              </div>
              <div className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground ring-1 ring-background"
                style={{ left: pos(auc.median) }} />
            </div>
          </div>
        ))}
        <div className="col-start-2 mt-1 flex justify-between text-muted-foreground">
          <span>0</span><span>{fmt(max / 2, 0)}</span><span>{fmt(max, 0)}</span>
        </div>
      </div>
    </figure>
  );
}

type Regimen = Current | Recommendation;
function column(title: string, r: Regimen): Column {
  const auc = 'auc24' in r ? r.auc24 : r.auc24_ss;
  return {
    title, auc, regimen: r,
    schedule: `${r.dose_mg} mg q${r.interval_h}h`,
  };
}

const metrics: { label: string; read: (column: Column) => number | undefined; kind?: 'probability' | 'auc' | 'dose' }[] = [
  { label: 'AUC24 (mg·h/L)', read: c => c.auc.median, kind: 'auc' },
  { label: 'Below target', read: c => c.regimen.p_below_target, kind: 'probability' },
  { label: 'Within (PTA)', read: c => c.regimen.pta, kind: 'probability' },
  { label: 'Above target', read: c => c.regimen.p_above_target, kind: 'probability' },
  { label: 'Peak (mg/L)', read: c => c.regimen.peak_ss_mg_l },
  { label: 'Trough (mg/L)', read: c => c.regimen.trough_ss_mg_l },
  { label: 'Dose (mg)', read: c => c.regimen.dose_mg, kind: 'dose' },
  { label: 'Interval (h)', read: c => c.regimen.interval_h },
  { label: 'Infusion (h)', read: c => c.regimen.infusion_duration_h },
  { label: 'Daily (mg)', read: c => 'daily_dose_mg' in c.regimen
    ? c.regimen.daily_dose_mg : c.regimen.dose_mg * 24 / c.regimen.interval_h },
];

export const flagLabels: Record<Recommendation['flags'][number], string> = {
  high_daily_dose: 'High daily dose',
  high_trough: 'Trough > 20',
};

export function RegimenComparison({ current, selected, target }: {
  current: Current;
  selected: Recommendation[];
  target: Target;
}) {
  const baseline = column('Current', current);
  const columns = [baseline, ...selected.map((r, i) => column(`Option ${i + 1}`, r))];
  return (
    <section id="regimen-comparison" tabIndex={-1} aria-labelledby="comparison-title" className="scroll-mt-24 border-t">
      <div className="bg-surface px-4 py-3">
        <h4 id="comparison-title" className="text-sm font-semibold">Compare with current regimen</h4>
        <p className="mt-1 text-xs text-muted-foreground">
          Current assumes the last dose repeats at the inferred interval (24 h for one dose).
          Changes are relative to current. Probability differences use percentage points (pp).
          Relative changes are omitted for zero baselines.
        </p>
      </div>
      <IntervalPlot columns={columns} target={target} />
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Steady-state comparison">
        <table className="w-full text-right text-xs tabular-nums">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 bg-background px-3 text-left">Metric</th>
              {columns.map((c) => (
                <th key={c.title} scope="col" className="px-3 py-3 whitespace-nowrap">
                  {c.title}<span className="block font-normal">{c.schedule}</span>
                  <ProbabilityBar regimen={c.regimen} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {metrics.map(({ label, read, kind }) => (
              <tr key={label} className="border-t">
                <th scope="row" className="sticky left-0 bg-background px-3 py-2 text-left font-medium">{label}</th>
                {columns.map((c) => {
                  const value = read(c);
                  const probability = kind === 'probability';
                  return (
                    <td key={c.title} className="px-3 py-2 align-top whitespace-nowrap">
                      {probability && value != null ? probabilityText(value) : fmt(value, kind === 'dose' ? 0 : kind === 'auc' ? 1 : 2)}
                      {kind === 'auc' && <span className="block">[{fmt(c.auc.p05, 1)}–{fmt(c.auc.p95, 1)}]</span>}
                      {c !== baseline && <span className="block text-muted-foreground">{change(value, read(baseline), probability)}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="border-t">
              <th scope="row" className="sticky left-0 bg-background px-3 py-2 text-left font-medium">Option flags</th>
              <td className="px-3 py-2">–</td>
              {selected.map((row) => (
                <td key={row.dose_mg + '-' + row.interval_h} className="px-3 py-2">
                  {row.flags.length ? row.flags.map(flag => <div key={flag} className="text-warn">{flagLabels[flag]}</div>) : 'None'}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
