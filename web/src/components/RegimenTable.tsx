import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useState } from 'react';
import type { EstimateResponse, Recommendation } from '@/api/client';
import { exposureBand, flagLabels, RegimenComparison } from './RegimenComparison';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { cn, fmt, pct } from '@/lib/utils';

type Key = 'auc' | 'pta';
type Sort = { key: Key; dir: 'asc' | 'desc' };

const value = (r: Recommendation, k: Key) => (k === 'auc' ? r.auc24.median : r.pta);

export function RegimenTable({ rows, target, current, onPrefill }: {
  rows: Recommendation[];
  target: EstimateResponse['target'];
  current?: EstimateResponse['current_regimen'];
  onPrefill?: (row: Recommendation) => void;
}) {
  const [selected, setSelected] = useState<Recommendation[]>([]);
  const band = exposureBand(target);
  // server order is pta desc with tie-break, stable sort keeps it
  const [sort, setSort] = useState<Sort>({ key: 'pta', dir: 'desc' });
  const sorted = [...rows].sort((a, b) => (value(a, sort.key) - value(b, sort.key)) * (sort.dir === 'asc' ? 1 : -1));
  const click = (key: Key) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'pta' ? 'desc' : 'asc' }));

  const sortHeader = (k: Key, label: string) => {
    const active = sort.key === k;
    const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
    return (
      <th scope="col" aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={cn(th, 'text-right')}>
        <button
          type="button"
          onClick={() => click(k)}
          className={cn('-mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 hover:text-foreground', active && 'text-foreground')}
        >
          {label}
          <Icon className="size-3.5" aria-hidden />
        </button>
      </th>
    );
  };

  return (
    <>
      {current && (
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3 text-xs">
          <p className="mr-auto" role="status">Select up to 3 options · {selected.length} selected</p>
          {selected.length > 0 && (
            <>
              <Button size="sm" onClick={() => document.getElementById('regimen-comparison')?.focus()}>View comparison</Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Clear selection</Button>
            </>
          )}
          <p className="w-full text-muted-foreground">
            Steady-state AUC24 target {band.low}–{band.high} mg·h/L at MIC {target.mic_mg_l} mg/L.
            Forecast copies the regimen for review without running a projection.
          </p>
        </div>
      )}
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Regimen options table">
        <table className="w-full text-[13px] tabular-nums">
          <caption className="sr-only">Regimen recommendations, sortable by AUC24 and PTA</caption>
          <thead>
            <tr className="border-b">
              {current && <th scope="col" className={th}>Compare</th>}
              <th scope="col" className={cn(th, 'pl-5 text-right')}>
                Dose (mg)
              </th>
              <th scope="col" className={th}>
                Interval
              </th>
              <th scope="col" className={cn(th, 'text-right')}>
                Infusion (h)
              </th>
              <th scope="col" className={cn(th, 'text-right')}>
                Daily (mg)
              </th>
              {sortHeader('auc', 'AUC24 median [p05–p95]')}
              <th scope="col" className={cn(th, 'text-right')}>
                Peak (mg/L)
              </th>
              <th scope="col" className={cn(th, 'text-right')}>
                Trough (mg/L)
              </th>
              {sortHeader('pta', 'PTA')}
              <th scope="col" className={cn(th, 'pr-5')}>
                Flags
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const ratio = r.auc24.median / target.mic_mg_l;
              const inTarget = ratio >= target.auc_low && ratio <= target.auc_high;
              const checked = selected.includes(r);
              const schedule = `${r.dose_mg} mg every ${r.interval_h} h over ${r.infusion_duration_h} h`;
              return (
                <tr key={schedule} className={cn('border-b last:border-b-0 hover:bg-surface', checked && 'bg-accent/10')}>
                  {current && (
                    <td className={td}>
                      <label className="flex min-h-7 items-center gap-1 text-xs">
                        <input type="checkbox" className="size-4 accent-accent" checked={checked}
                          aria-label={`Compare ${schedule}`} disabled={!checked && selected.length >= 3}
                          onChange={() => setSelected(checked ? selected.filter((s) => s !== r) : [...selected, r])} />
                        {checked && `#${selected.indexOf(r) + 1}`}
                      </label>
                      {onPrefill && <button type="button" aria-label={`Forecast this regimen: ${schedule}`}
                        className="min-h-7 text-xs font-medium text-accent underline underline-offset-2"
                        onClick={() => onPrefill(r)}>Forecast</button>}
                    </td>
                  )}
                  <td className={cn(td, 'pl-5 text-right font-medium')}>{r.dose_mg.toLocaleString('en-US')}</td>
                  <td className={td}>q{r.interval_h}h</td>
                  <td className={cn(td, 'text-right')}>{fmt(r.infusion_duration_h)}</td>
                  <td className={cn(td, 'text-right')}>{r.daily_dose_mg.toLocaleString('en-US')}</td>
                  <td className={cn(td, 'text-right whitespace-nowrap')}>
                    <span className={cn(inTarget ? 'font-medium text-foreground' : 'text-muted-foreground')}>{fmt(r.auc24.median, 0)}</span>{' '}
                    <span className="text-muted-foreground">
                      [{fmt(r.auc24.p05, 0)}–{fmt(r.auc24.p95, 0)}]
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {inTarget ? 'Median in target' : ratio < target.auc_low ? 'Median below target' : 'Median above target'}
                    </span>
                  </td>
                  <td className={cn(td, 'text-right')}>{fmt(r.peak_ss_mg_l)}</td>
                  <td className={cn(td, 'text-right')}>{fmt(r.trough_ss_mg_l)}</td>
                  <td className={cn(td, 'text-right')}>
                    <span className="inline-flex items-center justify-end gap-2">
                      <span
                        className="hidden h-1 w-10 overflow-hidden rounded-full bg-surface ring-1 ring-border 2xl:inline-block"
                        aria-hidden
                      >
                        <span className="block h-full bg-accent" style={{ width: pct(r.pta) }} />
                      </span>
                      <span className="w-9 font-medium">{pct(r.pta)}</span>
                    </span>
                  </td>
                  <td className={cn(td, 'pr-5')}>
                    <span className="flex flex-wrap gap-1">
                      {r.flags.map((f) => (
                        <Badge key={f} tone="warn">
                          {flagLabels[f]}
                        </Badge>
                      ))}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {current && selected.length > 0 && (
        <RegimenComparison current={current} selected={selected} target={target} />
      )}
    </>
  );
}

const th = 'whitespace-nowrap px-2.5 py-2.5 text-left text-xs font-medium text-muted-foreground';
const td = 'px-2.5 py-2';
