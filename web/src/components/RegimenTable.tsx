import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useState } from 'react';
import type { Recommendation } from '@/api/client';
import { Badge } from './ui/badge';
import { cn, fmt, pct } from '@/lib/utils';

type Key = 'auc' | 'pta';
type Sort = { key: Key; dir: 'asc' | 'desc' };

const FLAG_LABEL: Record<Recommendation['flags'][number], string> = {
  high_daily_dose: 'High daily dose',
  high_trough: 'Trough > 20',
};

const value = (r: Recommendation, k: Key) => (k === 'auc' ? r.auc24.median : r.pta);

export function RegimenTable({ rows, target }: { rows: Recommendation[]; target: { auc_low: number; auc_high: number } }) {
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
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Regimen options table">
      <table className="w-full text-[13px] tabular-nums">
        <caption className="sr-only">Regimen recommendations, sortable by AUC24 and PTA</caption>
        <thead>
          <tr className="border-b">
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
            const inTarget = r.auc24.median >= target.auc_low && r.auc24.median <= target.auc_high;
            return (
              <tr key={`${r.dose_mg}-${r.interval_h}`} className="border-b last:border-b-0 hover:bg-surface">
                <td className={cn(td, 'pl-5 text-right font-medium')}>{r.dose_mg.toLocaleString('en-US')}</td>
                <td className={td}>q{r.interval_h}h</td>
                <td className={cn(td, 'text-right')}>{fmt(r.infusion_duration_h)}</td>
                <td className={cn(td, 'text-right')}>{r.daily_dose_mg.toLocaleString('en-US')}</td>
                <td className={cn(td, 'text-right whitespace-nowrap')}>
                  <span className={cn(inTarget ? 'font-medium text-foreground' : 'text-muted-foreground')}>{fmt(r.auc24.median, 0)}</span>{' '}
                  <span className="text-muted-foreground">
                    [{fmt(r.auc24.p05, 0)}–{fmt(r.auc24.p95, 0)}]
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
                        {FLAG_LABEL[f]}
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
  );
}

const th = 'whitespace-nowrap px-2.5 py-2.5 text-left text-xs font-medium text-muted-foreground';
const td = 'px-2.5 py-2';
