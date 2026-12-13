import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { EstimateResponse } from '@/api/client';
import { clockAt } from '@/lib/time';
import { fmt } from '@/lib/utils';

type Props = { res: EstimateResponse };
type Row = { t: number; post: number; prior: number; band: [number, number] };

const axisTick = { fontSize: 12, fill: 'var(--muted-foreground)' };
// text halo keeps labels legible over curves
const halo = { fontSize: 11, fill: 'var(--muted-foreground)', stroke: 'var(--background)', strokeWidth: 4, paintOrder: 'stroke' } as const;

export function ConcChart({ res }: Props) {
  const { curve, observations, target_band_mg_l: band, target } = res;
  const data: Row[] = curve.time_h.map((t, i) => ({
    t,
    post: curve.posterior_median[i] ?? 0,
    prior: curve.prior_median[i] ?? 0,
    band: [curve.posterior_p05[i] ?? 0, curve.posterior_p95[i] ?? 0],
  }));
  const obs = observations.map((o) => ({ t: o.time_h, obs: o.concentration_mg_l, infusion: o.during_infusion }));
  const tMax = curve.time_h[curve.time_h.length - 1] ?? 24;
  const step = tMax > 96 ? 24 : tMax > 48 ? 12 : 6;
  const ticks = Array.from({ length: Math.floor(tMax / step) + 1 }, (_, i) => i * step);
  const yMax = Math.ceil(Math.max(band.high, ...curve.posterior_p95, ...obs.map((o) => o.obs)) / 10) * 10;
  const lastObs = curve.last_observation_h;
  const peak = Math.max(...curve.posterior_median);
  const summary =
    `Concentration-time chart over ${fmt(tMax, 0)} hours from first dose. ` +
    `Posterior median peaks at ${fmt(peak)} mg/L; 90% interval shaded. ` +
    `${obs.length} observed level${obs.length === 1 ? '' : 's'}. Dashed line is the population prior prediction. ` +
    `Target band ${fmt(band.low)} to ${fmt(band.high)} mg/L (average concentration equivalent of AUC ${target.auc_low} to ${target.auc_high}).` +
    (lastObs != null ? ` Beyond ${fmt(lastObs)} h the curve is extrapolated.` : ' No levels: whole curve is a prior prediction.');

  return (
    <figure className="m-0">
      <div role="img" aria-label={summary} data-testid="conc-chart">
        <ResponsiveContainer width="100%" height={320} initialDimension={{ width: 800, height: 320 }}>
          <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: -8 }} accessibilityLayer={false}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis
              dataKey="t"
              type="number"
              domain={[0, tMax]}
              ticks={ticks}
              tickFormatter={(v: number) => `${v}`}
              tick={axisTick}
              tickLine={false}
              axisLine={{ stroke: 'var(--border)' }}
              label={{
                value: 'hours from first dose',
                position: 'insideBottomRight',
                offset: -2,
                fontSize: 11,
                fill: 'var(--muted-foreground)',
              }}
              height={36}
            />
            <YAxis
              domain={[0, yMax]}
              tick={axisTick}
              tickLine={false}
              axisLine={false}
              width={56}
              label={{ value: 'mg/L', angle: -90, position: 'insideLeft', offset: 14, fontSize: 11, fill: 'var(--muted-foreground)' }}
            />
            <ReferenceArea
              y1={band.low}
              y2={band.high}
              fill="var(--chart-target)"
              fillOpacity={1}
              stroke="none"
              ifOverflow="extendDomain"
              label={{ value: `Css,avg equivalent of AUC ${target.auc_low}–${target.auc_high}`, position: 'insideBottomLeft', ...halo }}
              data-series="target"
            />
            {lastObs != null && lastObs < tMax && (
              <>
                <ReferenceArea x1={lastObs} x2={tMax} fill="var(--chart-grid)" fillOpacity={0.45} stroke="none" />
                <ReferenceLine
                  x={lastObs}
                  stroke="var(--chart-prior)"
                  strokeDasharray="2 3"
                  label={{ value: 'extrapolation', position: 'insideTopLeft', ...halo, dx: 4 }}
                />
              </>
            )}
            <Area
              dataKey="band"
              stroke="none"
              fill="var(--chart-band)"
              fillOpacity={1}
              isAnimationActive={false}
              name="90% interval"
              className="series-band"
            />
            <Line
              dataKey="prior"
              stroke="var(--chart-prior)"
              strokeWidth={1.5}
              strokeDasharray="5 4"
              dot={false}
              activeDot={false}
              isAnimationActive={false}
              name="Prior (population)"
              className="series-prior"
            />
            <Line
              dataKey="post"
              stroke="var(--chart-line)"
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
              name="Posterior median"
              className="series-posterior"
            />
            <Scatter
              data={obs}
              dataKey="obs"
              isAnimationActive={false}
              name="Observed"
              className="series-observed"
              shape={(p: { cx?: number; cy?: number; payload?: { infusion: boolean } }) => (
                <circle
                  cx={p.cx}
                  cy={p.cy}
                  r={4.5}
                  fill={p.payload?.infusion ? 'var(--background)' : 'var(--chart-obs)'}
                  stroke="var(--chart-obs)"
                  strokeWidth={1.5}
                  className="obs-point"
                />
              )}
            />
            <Tooltip
              cursor={{ stroke: 'var(--border)' }}
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const row = payload.find((p) => p.payload && 'post' in p.payload)?.payload as Row | undefined;
                const t = typeof label === 'number' ? label : row?.t;
                if (t == null) return null;
                const o = obs.find((x) => Math.abs(x.t - t) < 0.01);
                return (
                  <div className="rounded-md border bg-background px-3 py-2 text-xs tabular-nums shadow-md">
                    <div className="mb-1 font-medium">
                      {fmt(t, 2)} h <span className="font-normal text-muted-foreground">· {clockAt(curve.t0, t)}</span>
                    </div>
                    {row && (
                      <>
                        <div>
                          Posterior {fmt(row.post)} mg/L{' '}
                          <span className="text-muted-foreground">
                            ({fmt(row.band[0])}–{fmt(row.band[1])})
                          </span>
                        </div>
                        <div className="text-muted-foreground">Prior {fmt(row.prior)} mg/L</div>
                      </>
                    )}
                    {o && <div>Observed {fmt(o.obs)} mg/L</div>}
                  </div>
                );
              }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="sr-only">{summary}</figcaption>
      {observations.length > 0 && (
        // wrapper clips: tables ignore sr-only width and widen page
        <div className="sr-only">
          <table>
            <caption>Observed levels versus predictions</caption>
            <thead>
              <tr>
                <th scope="col">Hours from first dose</th>
                <th scope="col">Clock time</th>
                <th scope="col">Observed (mg/L)</th>
                <th scope="col">Posterior predicted (mg/L)</th>
                <th scope="col">Prior predicted (mg/L)</th>
              </tr>
            </thead>
            <tbody>
              {observations.map((o) => (
                <tr key={o.time_h}>
                  <td>{fmt(o.time_h, 2)}</td>
                  <td>{clockAt(curve.t0, o.time_h)}</td>
                  <td>{fmt(o.concentration_mg_l)}</td>
                  <td>{fmt(o.predicted_map_mg_l)}</td>
                  <td>{fmt(o.predicted_prior_mg_l)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  );
}

export function ChartLegend() {
  const item = 'inline-flex items-center gap-1.5';
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Chart legend">
      <li className={item}>
        <svg width="16" height="8" aria-hidden>
          <line x1="0" y1="4" x2="16" y2="4" stroke="var(--chart-line)" strokeWidth="2" />
        </svg>
        Posterior median
      </li>
      <li className={item}>
        <span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: 'var(--chart-band)' }} aria-hidden />
        90% interval
      </li>
      <li className={item}>
        <svg width="16" height="8" aria-hidden>
          <line x1="0" y1="4" x2="16" y2="4" stroke="var(--chart-prior)" strokeWidth="1.5" strokeDasharray="4 3" />
        </svg>
        Prior
      </li>
      <li className={item}>
        <svg width="10" height="10" aria-hidden>
          <circle cx="5" cy="5" r="3.5" fill="var(--chart-obs)" />
        </svg>
        Observed
      </li>
      <li className={item}>
        <svg width="10" height="10" aria-hidden>
          <circle cx="5" cy="5" r="3.5" fill="none" stroke="var(--chart-obs)" strokeWidth="1.5" />
        </svg>
        During infusion
      </li>
      <li className={item}>
        <span
          className="inline-block h-2.5 w-4 rounded-sm border border-border"
          style={{ background: 'var(--chart-target)' }}
          aria-hidden
        />
        Target Css,avg
      </li>
    </ul>
  );
}
