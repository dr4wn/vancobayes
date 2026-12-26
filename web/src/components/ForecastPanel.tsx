import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Loader2 } from 'lucide-react';
import { api, ApiValidationError, type EstimateRequest, type EstimateResponse, type Recommendation } from '@/api/client';
import { isoToLocal, localToIso } from '@/lib/time';
import { fmt } from '@/lib/utils';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Field, Input } from './ui/field';

type Forecast = NonNullable<EstimateResponse['forecast']>;
type Values = {
  start: string;
  firstDose: string;
  dose: string;
  interval: string;
  infusion: string;
  count: string;
};

function defaults(request: EstimateRequest): Values {
  const doses = [...request.doses].sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time));
  const last = doses[doses.length - 1]!;
  const previous = doses[doses.length - 2];
  const latestDoseEnd = Math.max(
    ...doses.map((dose) => Date.parse(dose.start_time) + dose.infusion_duration_h * 3600e3),
  );
  const latest = Math.max(
    latestDoseEnd,
    Date.parse(request.patient.scr_measured_at),
    ...(request.levels ?? []).map((level) => Date.parse(level.time)),
  );
  const rawInterval = previous ? (Date.parse(last.start_time) - Date.parse(previous.start_time)) / 3600e3 : 24;
  const interval = Math.min(48, Math.max(4, Math.round(rawInterval * 2) / 2));
  const start = isoToLocal(new Date(latest).toISOString());
  return {
    start,
    firstDose: start,
    dose: String(last.dose_mg),
    interval: String(interval),
    infusion: String(last.infusion_duration_h),
    count: String(Math.min(60, Math.max(1, Math.ceil(48 / interval)))),
  };
}

const exposure = (label: string, x: { median: number; p05: number; p95: number }) => (
  <div>
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="mt-0.5 font-medium tabular-nums">
      {fmt(x.median, 0)} <span className="font-normal text-muted-foreground">({fmt(x.p05, 0)}–{fmt(x.p95, 0)}) mg·h/L</span>
    </dd>
  </div>
);

export type ForecastHandle = { prefill: (row: Recommendation) => void };

export function ForecastPanel({
  ref,
  request,
  onForecast,
  onPendingChange,
}: {
  ref?: Ref<ForecastHandle>;
  request: EstimateRequest;
  onForecast: (forecast: Forecast | null, provenance?: EstimateResponse['provenance']) => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const [values, setValues] = useState<Values>(() => defaults(request));
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const generation = useRef(0);

  useEffect(() => () => {
    generation.current += 1;
  }, []);

  function edit(changes: Partial<Values>) {
    generation.current += 1;
    setValues((current) => ({ ...current, ...changes }));
    setForecast(null);
    onForecast(null);
    setFailure(null);
    setLoading(false);
    onPendingChange?.(false);
  }

  useImperativeHandle(ref, () => ({
    prefill(row) {
      edit({
        dose: String(row.dose_mg),
        interval: String(row.interval_h),
        infusion: String(row.infusion_duration_h),
      });
      document.getElementById('forecast-firstDose')?.focus();
    },
  }));

  async function run() {
    if (Object.values(values).some((value) => value.trim() === '')) {
      setFailure('Complete every forecast field.');
      return;
    }
    const id = ++generation.current;
    setLoading(true);
    onPendingChange?.(true);
    setFailure(null);
    setForecast(null);
    onForecast(null);
    const forecastRequest = {
      start_time: localToIso(values.start),
      proposed_regimen: {
        dose_mg: Number(values.dose),
        first_dose_time: localToIso(values.firstDose),
        interval_h: Number(values.interval),
        infusion_duration_h: Number(values.infusion),
        number_of_doses: Number(values.count),
      },
    };
    try {
      const response = await api.estimate({ ...request, forecast: forecastRequest });
      if (id !== generation.current) return;
      if (!response.forecast) {
        setFailure('Forecast withheld because the fitted estimate is unreliable.');
        return;
      }
      setForecast(response.forecast);
      onForecast(response.forecast, response.provenance);
    } catch (error) {
      if (id !== generation.current) return;
      setFailure(
        error instanceof ApiValidationError
          ? error.detail.map((item) => item.msg).join(' ')
          : 'The forecast is unavailable. Select Compare scenarios to retry.',
      );
    } finally {
      if (id === generation.current) {
        setLoading(false);
        onPendingChange?.(false);
      }
    }
  }

  const field = (key: keyof Values, label: string, unit?: string, type: 'number' | 'datetime-local' = 'number') => {
    const id = `forecast-${key}`;
    const limits: Partial<Record<keyof Values, { min: number; max: number }>> = {
      dose: { min: 100, max: 4000 },
      interval: { min: 4, max: 48 },
      infusion: { min: 0.25, max: 24 },
      count: { min: 1, max: 60 },
    };
    return (
      <Field id={id} label={label} unit={unit}>
        <Input
          id={id}
          type={type}
          inputMode={type === 'number' ? 'decimal' : undefined}
          step={key === 'infusion' || key === 'interval' ? '0.25' : key === 'count' ? '1' : undefined}
          min={limits[key]?.min}
          max={limits[key]?.max}
          value={values[key]}
          onChange={(event) => edit({ [key]: event.target.value })}
          className={type === 'datetime-local' ? 'px-2 text-[13px]' : undefined}
        />
      </Field>
    );
  };

  return (
    <Card className="mb-5" data-testid="forecast-panel">
      <div className="border-b px-5 py-4">
        <h2 className="text-[15px] font-semibold tracking-tight">Educational what-if forecast</h2>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Compare no additional doses with a regimen you enter over the next 24 and 48 hours. This is a projection, not a dosing recommendation.
        </p>
      </div>
      <form
        aria-label="What-if forecast"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
        className="px-5 py-4"
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {field('start', 'Forecast starts', 'local', 'datetime-local')}
          {field('firstDose', 'First proposed dose', 'local', 'datetime-local')}
          {field('dose', 'Proposed dose', 'mg')}
          {field('interval', 'Interval', 'hours')}
          {field('infusion', 'Infusion duration', 'hours')}
          {field('count', 'Number of doses')}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" disabled={loading}>
            {loading && <Loader2 className="animate-spin" aria-hidden />}
            {loading ? 'Comparing scenarios…' : 'Compare scenarios'}
          </Button>
          <p className="text-xs text-muted-foreground">Review both times and the dose count before comparing. Selecting a regimen keeps these fields unchanged.</p>
        </div>
        {failure && <p role="alert" className="mt-3 text-[13px] text-danger">{failure}</p>}
      </form>
      {forecast && (
        <div role="status" className="border-t px-5 py-4" data-testid="forecast-exposure">
          <div className="grid gap-4 md:grid-cols-2">
            <section aria-labelledby="forecast-none-h">
              <h3 id="forecast-none-h" className="text-[13px] font-semibold">No additional doses</h3>
              <dl className="mt-2 grid gap-2 text-xs">
                {exposure('AUC, first 24 h', forecast.no_additional_doses.auc_0_24)}
                {exposure('AUC, first 48 h', forecast.no_additional_doses.auc_0_48)}
              </dl>
            </section>
            <section aria-labelledby="forecast-proposed-h">
              <h3 id="forecast-proposed-h" className="text-[13px] font-semibold">User-proposed regimen</h3>
              <dl className="mt-2 grid gap-2 text-xs">
                {exposure('AUC, first 24 h', forecast.proposed_regimen.auc_0_24)}
                {exposure('AUC, first 48 h', forecast.proposed_regimen.auc_0_48)}
              </dl>
            </section>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            Values are medians with 90% posterior-parameter intervals. They do not include future residual or process error and assume pharmacokinetics and renal function remain unchanged.
          </p>
        </div>
      )}
    </Card>
  );
}
