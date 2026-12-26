import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { CloudOff } from 'lucide-react';
import {
  api,
  ApiValidationError,
  STATIC_DEMO,
  type EstimateRequest,
  type EstimateResponse,
  type SamplePatient,
  type ValidationError,
} from './api/client';
import { EmptyState } from './components/EmptyState';
import { ErrorSummary } from './components/ErrorSummary';
import { InputsPanel } from './components/InputsPanel';
import { ModelDrawer } from './components/ModelDrawer';
import { Results } from './components/Results';
import { V1Sensitivity } from './components/V1Sensitivity';
import { ForecastPanel, type ForecastHandle } from './components/ForecastPanel';
import { DosingNote } from './components/DosingNote';
import { SampleMenu } from './components/SampleMenu';
import { fromRequest, initialForm, locKey, toRequest, type FormState } from './lib/form';
import { takeQueryParam } from './lib/router';

export default function App() {
  // deep links: /app?sample=<id> loads and estimates, /app?panel=model opens model drawer
  const [modelOpen] = useState(() => new URLSearchParams(window.location.search).get('panel') === 'model');
  const [form, setForm] = useState<FormState>(initialForm);
  const [errors, setErrors] = useState<ValidationError[]>([]);
  const [result, setResult] = useState<{ res: EstimateResponse; req: EstimateRequest } | null>(null);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [forecast, setForecast] = useState<NonNullable<EstimateResponse['forecast']> | null>(null);
  const [forecastProvenance, setForecastProvenance] = useState<EstimateResponse['provenance'] | null>(null);
  const [forecastPending, setForecastPending] = useState(false);
  const [samples, setSamples] = useState<SamplePatient[] | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const forecastPanel = useRef<ForecastHandle>(null);

  useEffect(() => {
    if (errors.length) summaryRef.current?.focus();
  }, [errors]);

  const errorMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of errors) {
      const k = locKey(e.loc);
      m.set(k, m.has(k) ? `${m.get(k)}; ${e.msg}` : e.msg);
    }
    return m;
  }, [errors]);

  // results must not silently describe different inputs
  const outdated = useMemo(() => result != null && JSON.stringify(toRequest(form).request) !== JSON.stringify(result.req), [form, result]);
  const ready = !outdated && !loading && failure == null && errors.length === 0;

  // A reverted edit must not revive a projection from an unmounted forecast form.
  if (outdated && (forecast || forecastPending)) {
    setForecast(null);
    setForecastProvenance(null);
    setForecastPending(false);
  }

  async function run(f: FormState) {
    const built = toRequest(f);
    setFailure(null);
    if (!built.request) {
      setErrors(built.errors);
      return;
    }
    setForecast(null);
    setForecastProvenance(null);
    setForecastPending(false);
    setLoading(true);
    try {
      const res = await api.estimate(built.request);
      setErrors([]);
      setResult({ res, req: built.request });
    } catch (e) {
      if (e instanceof ApiValidationError) setErrors(e.detail);
      else setFailure(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  function acceptForecast(
    value: NonNullable<EstimateResponse['forecast']> | null,
    provenance?: EstimateResponse['provenance'],
  ) {
    setForecast(value);
    setForecastProvenance(value ? provenance ?? null : null);
  }

  const loadSample = (s: SamplePatient) => {
    const f = fromRequest(s.request);
    setForm(f);
    void run(f);
  };
  const loadLinkedSample = useEffectEvent(loadSample);

  useEffect(() => {
    takeQueryParam('panel');
    const wanted = takeQueryParam('sample');
    api.samples().then(
      (list) => {
        setSamples(list);
        const s = list.find((x) => x.id === wanted);
        if (s) loadLinkedSample(s);
      },
      () => setSamples([]),
    );
  }, []);

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !loading) {
      e.preventDefault();
      void run(form);
    }
  });
  useEffect(() => {
    // capture phase + preventDefault keeps focused buttons and menu triggers from also activating
    const h = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, []);

  return (
    <>
      <div className="border-b bg-background">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
          <h1 className="text-[15px] font-semibold tracking-tight">
            Vancomycin AUC calculator
            <span className="ml-2 hidden font-normal text-muted-foreground md:inline">Bayesian, educational</span>
          </h1>
          <div role="group" aria-label="Calculator tools" className="flex flex-wrap items-center gap-2">
            <SampleMenu samples={samples} onSelect={loadSample} />
            <ModelDrawer defaultOpen={modelOpen} />
          </div>
        </div>
      </div>
      <div className="mx-auto grid max-w-[1440px] gap-6 px-4 py-6 sm:px-6 min-[900px]:grid-cols-[420px_minmax(0,1fr)] xl:grid-cols-[460px_minmax(0,1fr)]">
        <InputsPanel
          form={form}
          setForm={setForm}
          err={(k) => errorMap.get(k)}
          loading={loading}
          onSubmit={() => void run(form)}
          summary={errors.length > 0 && <ErrorSummary ref={summaryRef} errors={errors} />}
        />
        <section aria-labelledby="results-h" className="min-w-0">
          {STATIC_DEMO && loading && (
            <p role="status" className="mb-5 text-sm text-muted-foreground">
              Running the estimate in your browser. The first estimate downloads about 25 MB and may take a moment.
            </p>
          )}
          {failure && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-md border border-danger-border bg-danger-soft px-3.5 py-3 text-[13px]"
            >
              <CloudOff className="mt-px size-4 shrink-0 text-danger" aria-hidden />
              <p>
                <span className="font-semibold text-danger">Estimation service unavailable.</span> {failure}
                {STATIC_DEMO && ' Select Estimate to retry.'}
              </p>
            </div>
          )}
          {result && ready && (
            <>
              <ForecastPanel
                ref={forecastPanel}
                key={`forecast-${JSON.stringify(result.req)}`}
                request={result.req}
                onForecast={acceptForecast}
                onPendingChange={setForecastPending}
              />
              <V1Sensitivity key={`v1-${JSON.stringify(result.req)}`} request={result.req} />
            </>
          )}
          {result ? (
            <>
              <Results
                res={result.res}
                forecast={ready ? forecast : null}
                loading={loading}
                outdated={outdated}
                onPrefill={ready ? (row) => forecastPanel.current?.prefill(row) : undefined}
              />
              <DosingNote
                request={result.req}
                result={result.res}
                forecast={ready ? forecast : null}
                forecastProvenance={ready ? forecastProvenance : null}
                disabled={!ready}
                forecastPending={forecastPending}
              />
            </>
          ) : (
            <EmptyState samples={samples} onSample={loadSample} />
          )}
        </section>
      </div>
    </>
  );
}
