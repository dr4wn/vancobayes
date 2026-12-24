import { useEffect, useState } from 'react';
import { api, STATIC_DEMO, type EstimateRequest, type EstimateResponse } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { fields, teachingCases, type Exercise } from '@/lib/teaching';
import { fmt } from '@/lib/utils';

const stamp = (time: string) => new Date(time).toISOString().slice(0, 16).replace('T', ' ');

function values(request: EstimateRequest) {
  const level = request.levels![1]!;
  return [stamp(level.time), level.concentration_mg_l + ' mg/L', request.patient.on_hemodialysis ? 'Yes' : 'No'];
}

function Exposure({ title, result }: { title: string; result: EstimateResponse }) {
  const auc = result.current_regimen.auc24_ss;
  const unreliable = result.warnings.some(w => w.code === 'numerical_issue' && w.severity === 'critical');
  return (
    <div className="rounded-md border p-3">
      <h3 className="font-medium">{title}</h3>
      {unreliable ? <p>Unreliable estimate</p> : (
        <p className="my-1 tabular-nums">
          <strong className="text-xl">{fmt(auc.median, 0)}</strong> mg·h/L
          <span className="block text-xs">90% interval {fmt(auc.p05, 0)}–{fmt(auc.p95, 0)} mg·h/L</span>
        </p>
      )}
      {result.warnings.length === 0 && <p className="mt-2 text-xs">No engine warnings</p>}
      {result.warnings.map((w, i) => <p className="mt-2 text-xs" key={i}><strong>{w.severity}</strong> · {w.message}</p>)}
    </div>
  );
}

function Challenge({ exercise }: { exercise: Exercise }) {
  const { source, entered, answer, why } = exercise;
  const [choice, setChoice] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [pair, setPair] = useState<[EstimateResponse, EstimateResponse] | 'failed' | null>(null);
  const original = values(source);
  const copied = values(entered);
  const last = source.doses.at(-1)!;

  async function compare() {
    setRevealed(true);
    setPair(null);
    try {
      setPair(await Promise.all([api.estimate(entered), api.estimate(source)]));
    } catch {
      setPair('failed');
    }
  }

  return (
    <Card className="mt-5 p-4 sm:p-6">
      <p className="text-sm text-muted-foreground">
        SCr {source.patient.scr_mg_dl} mg/dL · Last infusion {stamp(last.start_time)} UTC, {last.dose_mg} mg over {last.infusion_duration_h} h
      </p>
      <table className="my-5 w-full table-fixed text-left text-xs tabular-nums sm:text-sm">
        <caption className="sr-only">Synthetic record comparison</caption>
        <thead><tr><th>Field</th><th>Source record</th><th>Calculator entry</th></tr></thead>
        <tbody>
          {fields.map((field, i) => (
            <tr key={field} className={revealed && i === answer ? 'bg-accent-soft font-semibold' : ''}>
              <th scope="row" className="border-t py-3 pr-2 font-medium wrap-anywhere">{field}</th>
              <td className="border-t pr-2 wrap-anywhere">{original[i]}</td>
              <td className="border-t wrap-anywhere">{copied[i]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <fieldset disabled={revealed}>
        <legend className="font-semibold">Which field was copied incorrectly?</legend>
        <div className="my-3 flex flex-wrap gap-2">
          {fields.map((field, i) => (
            <label key={field} className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <input type="radio" name="field" checked={choice === i} onChange={() => setChoice(i)} />
              {field}
            </label>
          ))}
        </div>
      </fieldset>
      {!revealed && <Button variant="primary" disabled={choice === null} onClick={compare}>Reveal answer</Button>}
      <div aria-live="polite">
        {revealed && (
          <section className="mt-4 space-y-3 border-t pt-4">
            <h2 className="font-semibold">{choice === answer ? 'Correct' : 'Check again'} · {fields[answer]}</h2>
            <p>{why}</p>
            <p>A plausible estimate can still come from an incorrect entry. A missing warning does not confirm the data.</p>
            <h3 className="font-semibold">Steady-state AUC24 · median</h3>
            {pair === null ? <p role="status">Comparing estimates… {STATIC_DEMO && 'The browser may need to download the engine first.'}</p>
              : pair === 'failed' ? (
                <div role="alert">Comparison unavailable. <Button onClick={compare}>Retry comparison</Button></div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Exposure title="As entered" result={pair[0]} />
                  <Exposure title="Corrected entry" result={pair[1]} />
                </div>
              )}
          </section>
        )}
      </div>
    </Card>
  );
}

export default function Learn() {
  const [cases, setCases] = useState<Exercise[] | null>(null);
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    api.samples().then(samples => {
      const sample = samples.find(s => s.id === 'stable')?.request;
      if (active) setCases(sample?.levels?.[1] && sample.doses.length ? teachingCases(sample) : []);
    }).catch(() => { if (active) setCases([]); });
    return () => { active = false; };
  }, [attempt]);

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <p className="text-sm font-medium text-accent">Teaching mode · Synthetic cases only</p>
      <h1 className="my-2 text-2xl font-semibold">Spot the error</h1>
      <p className="mb-5">Compare the source record with the calculator entry. Find one mismatch, then see how it changes the estimate.</p>
      {cases === null ? <p role="status">Loading cases…</p> : !cases.length ? (
        <div role="alert">Cases unavailable. <Button onClick={() => { setCases(null); setAttempt(attempt + 1); }}>Retry</Button></div>
      ) : (
        <>
          <div role="group" aria-label="Choose a case" className="flex flex-wrap gap-2">
            {cases.map((_, i) => (
              <Button key={i} aria-pressed={i === index} variant={i === index ? 'primary' : 'outline'} onClick={() => setIndex(i)}>
                Case {i + 1}
              </Button>
            ))}
          </div>
          <Challenge key={index} exercise={cases[index]!} />
        </>
      )}
    </div>
  );
}
