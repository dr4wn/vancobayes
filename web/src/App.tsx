import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { CloudOff } from 'lucide-react';
import {
  api,
  ApiValidationError,
  type EstimateRequest,
  type EstimateResponse,
  type SamplePatient,
  type ValidationError,
} from './api/client';
import { EmptyState } from './components/EmptyState';
import { ErrorSummary } from './components/ErrorSummary';
import { Header } from './components/Header';
import { InputsPanel } from './components/InputsPanel';
import { Results } from './components/Results';
import { useTheme } from './hooks/useTheme';
import { fromRequest, initialForm, locKey, toRequest, type FormState } from './lib/form';

export default function App() {
  const { theme, toggle } = useTheme();
  const [form, setForm] = useState<FormState>(initialForm);
  const [errors, setErrors] = useState<ValidationError[]>([]);
  const [result, setResult] = useState<{ res: EstimateResponse; req: EstimateRequest } | null>(null);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [samples, setSamples] = useState<SamplePatient[] | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.samples().then(setSamples, () => setSamples([]));
  }, []);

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

  async function run(f: FormState) {
    const built = toRequest(f);
    setFailure(null);
    if (!built.request) {
      setErrors(built.errors);
      return;
    }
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

  const loadSample = (s: SamplePatient) => {
    const f = fromRequest(s.request);
    setForm(f);
    void run(f);
  };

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
    <div className="min-h-screen bg-surface">
      <Header theme={theme} onToggleTheme={toggle} samples={samples} onSample={loadSample} />
      <main className="mx-auto grid max-w-[1440px] gap-6 px-6 py-6 min-[900px]:grid-cols-[420px_minmax(0,1fr)] xl:grid-cols-[460px_minmax(0,1fr)]">
        <InputsPanel
          form={form}
          setForm={setForm}
          err={(k) => errorMap.get(k)}
          loading={loading}
          onSubmit={() => void run(form)}
          summary={errors.length > 0 && <ErrorSummary ref={summaryRef} errors={errors} />}
        />
        <section aria-labelledby="results-h" className="min-w-0">
          {failure && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-md border border-danger-border bg-danger-soft px-3.5 py-3 text-[13px]"
            >
              <CloudOff className="mt-px size-4 shrink-0 text-danger" aria-hidden />
              <p>
                <span className="font-semibold text-danger">Estimation service unavailable.</span> {failure}
              </p>
            </div>
          )}
          {result ? (
            <Results res={result.res} req={result.req} loading={loading} outdated={outdated} />
          ) : (
            <EmptyState samples={samples} onSample={loadSample} />
          )}
        </section>
      </main>
    </div>
  );
}
