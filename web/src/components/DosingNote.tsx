import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer } from 'lucide-react';
import { api, type EstimateRequest, type EstimateResponse, type ModelInfo } from '@/api/client';
import { fmt, probabilityText } from '@/lib/utils';
import { Button } from './ui/button';
import { Card } from './ui/card';

type Forecast = NonNullable<EstimateResponse['forecast']>;

type NoteRow = { label: string; value: string };

export type DosingNoteModel = {
  disclaimer: string;
  citation: string;
  doi: string | null;
  patient: NoteRow[];
  assumptions: NoteRow[];
  doses: { time: string; dose: string; infusion: string }[];
  levels: { time: string; concentration: string }[];
  estimates: NoteRow[];
  warnings: { severity: string; message: string }[];
  forecast: {
    start: string;
    proposal: string;
    noDose24: string;
    noDose48: string;
    proposed24: string;
    proposed48: string;
  } | null;
  provenance: NoteRow[];
};

const utc = (value: string) => new Date(value).toISOString().replace('.000Z', 'Z');
const interval = (value: { median: number; p05: number; p95: number }, digits = 0) =>
  `${fmt(value.median, digits)} (90% interval ${fmt(value.p05, digits)}–${fmt(value.p95, digits)})`;

export function buildDosingNote(
  request: EstimateRequest,
  result: EstimateResponse,
  model: ModelInfo,
  forecast: Forecast | null,
  forecastProvenance: EstimateResponse['provenance'] | null = null,
): DosingNoteModel {
  const patient = request.patient;
  const levels = request.levels ?? [];
  const parameter = (name: string) => result.parameters.find((item) => item.name === name);
  const estimate = (name: string, label: string) => {
    const item = parameter(name);
    return {
      label,
      value: item ? `${interval(item, name === 'half_life' ? 1 : 2)} ${item.unit}` : 'Not reported',
    };
  };
  const unreliable = result.warnings.some(
    (warning) => warning.code === 'numerical_issue' && warning.severity === 'critical',
  );

  return {
    disclaimer: result.disclaimer,
    citation: model.citation,
    doi: model.doi ?? null,
    patient: [
      { label: 'Age / sex', value: `${fmt(patient.age_years, 0)} years / ${patient.sex}` },
      { label: 'Weight / height', value: `${fmt(patient.weight_kg)} kg / ${fmt(patient.height_cm, 0)} cm` },
      { label: 'Serum creatinine', value: `${fmt(patient.scr_mg_dl, 2)} mg/dL at ${utc(patient.scr_measured_at)}` },
      { label: 'Hemodialysis', value: patient.on_hemodialysis ? 'Yes' : 'No' },
    ],
    assumptions: [
      { label: 'Model / method', value: `${result.model_id} / ${result.method === 'map' ? 'MAP Bayesian' : 'population prior only'}` },
      {
        label: 'Target',
        value: `AUC24/MIC ${result.target.auc_low}–${result.target.auc_high} h · MIC ${result.target.mic_mg_l} mg/L`,
      },
      {
        label: 'CrCl basis',
        value: `${result.crcl.weight_basis} weight, ${fmt(result.crcl.weight_used_kg)} kg used`,
      },
      {
        label: 'Uncertainty',
        value: '90% posterior-parameter intervals; future PK and renal function assumed unchanged',
      },
      {
        label: 'Sampling',
        value: `${request.options?.n_samples ?? 1000} draws; seed ${result.provenance.seed}`,
      },
    ],
    doses: [...request.doses]
      .sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time))
      .map((dose) => ({
        time: utc(dose.start_time),
        dose: `${fmt(dose.dose_mg, 0)} mg`,
        infusion: `${fmt(dose.infusion_duration_h, 2)} h`,
      })),
    levels: [...levels]
      .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
      .map((level) => ({
        time: utc(level.time),
        concentration: `${fmt(level.concentration_mg_l, 2)} mg/L`,
      })),
    estimates: [
      { label: 'AUC24, steady state', value: `${interval(result.current_regimen.auc24_ss)} mg·h/L` },
      estimate('CL', 'Clearance'),
      estimate('V1', 'Central volume'),
      estimate('half_life', 'Terminal half-life'),
      { label: 'CrCl', value: `${fmt(result.crcl.crcl_ml_min, 0)} mL/min` },
      {
        label: 'Recorded regimen',
        value: `${fmt(result.current_regimen.dose_mg, 0)} mg q${fmt(result.current_regimen.interval_h, 0)}h over ${fmt(result.current_regimen.infusion_duration_h, 2)} h`,
      },
      {
        label: 'AUC24/MIC probabilities',
        value: unreliable
          ? 'Not reported because the estimate is unreliable'
          : `Below ${probabilityText(result.current_regimen.p_below_target)} · Within (PTA) ${probabilityText(result.current_regimen.pta)} · Above ${probabilityText(result.current_regimen.p_above_target)}`,
      },
    ],
    warnings: result.warnings.map((warning) => ({
      severity: warning.severity,
      message: warning.message,
    })),
    forecast: forecast
      ? {
          start: utc(forecast.start_time),
          proposal: `${fmt(forecast.proposed_regimen.dose_mg, 0)} mg starting ${utc(forecast.proposed_regimen.first_dose_time)}, q${fmt(forecast.proposed_regimen.interval_h, 2)}h over ${fmt(forecast.proposed_regimen.infusion_duration_h, 2)} h, ${forecast.proposed_regimen.number_of_doses} dose(s)`,
          noDose24: `${interval(forecast.no_additional_doses.auc_0_24)} mg·h/L`,
          noDose48: `${interval(forecast.no_additional_doses.auc_0_48)} mg·h/L`,
          proposed24: `${interval(forecast.proposed_regimen.auc_0_24)} mg·h/L`,
          proposed48: `${interval(forecast.proposed_regimen.auc_0_48)} mg·h/L`,
        }
      : null,
    provenance: [
      { label: 'Version', value: result.provenance.app_version },
      { label: 'Build', value: result.provenance.git_sha },
      { label: 'Model SHA-256', value: result.provenance.model_sha256 },
      { label: 'Base request SHA-256', value: result.provenance.request_sha256 },
      ...(forecast && forecastProvenance
        ? [{ label: 'Forecast request SHA-256', value: forecastProvenance.request_sha256 }]
        : []),
      { label: 'Seed', value: String(result.provenance.seed) },
    ],
  };
}

function DefinitionList({ rows }: { rows: NoteRow[] }) {
  return (
    <dl className="dosing-note__list">
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function PrintableNote({ note }: { note: DosingNoteModel }) {
  return (
    <article className="dosing-note" data-testid="dosing-note" aria-label="Printable dosing note">
      <header className="dosing-note__header">
        <div>
          <h1>VancoBayes dosing note</h1>
          <p>Educational Bayesian estimate summary</p>
        </div>
        <strong>{note.disclaimer}</strong>
      </header>

      <div className="dosing-note__columns">
        <section>
          <h2>Accepted patient inputs</h2>
          <DefinitionList rows={note.patient} />
        </section>
        <section>
          <h2>Assumptions</h2>
          <DefinitionList rows={note.assumptions} />
        </section>
      </div>

      <div className="dosing-note__columns">
        <section>
          <h2>Recorded doses</h2>
          <table>
            <thead>
              <tr><th>Start (UTC)</th><th>Dose</th><th>Infusion</th></tr>
            </thead>
            <tbody>
              {note.doses.map((dose, index) => (
                <tr key={`${dose.time}-${index}`}><td>{dose.time}</td><td>{dose.dose}</td><td>{dose.infusion}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
        <section>
          <h2>Measured levels</h2>
          {note.levels.length ? (
            <table>
              <thead>
                <tr><th>Drawn (UTC)</th><th>Concentration</th></tr>
              </thead>
              <tbody>
                {note.levels.map((level, index) => (
                  <tr key={`${level.time}-${index}`}><td>{level.time}</td><td>{level.concentration}</td></tr>
                ))}
              </tbody>
            </table>
          ) : <p>No measured levels. Estimate uses the population prior.</p>}
        </section>
      </div>

      <section>
        <h2>Estimate from the recorded regimen</h2>
        <DefinitionList rows={note.estimates} />
      </section>

      {note.forecast && (
        <section>
          <h2>Educational what-if forecast</h2>
          <p><strong>Forecast start:</strong> {note.forecast.start}</p>
          <p><strong>User-entered proposal:</strong> {note.forecast.proposal}</p>
          <table>
            <thead>
              <tr><th>Scenario</th><th>AUC, first 24 h</th><th>AUC, first 48 h</th></tr>
            </thead>
            <tbody>
              <tr><td>No additional doses</td><td>{note.forecast.noDose24}</td><td>{note.forecast.noDose48}</td></tr>
              <tr><td>User-proposed regimen</td><td>{note.forecast.proposed24}</td><td>{note.forecast.proposed48}</td></tr>
            </tbody>
          </table>
          <p>This comparison is not a recommendation to administer or withhold a dose.</p>
        </section>
      )}

      <section>
        <h2>Warnings</h2>
        {note.warnings.length ? (
          <ul className="dosing-note__warnings">
            {note.warnings.map((warning, index) => (
              <li key={`${warning.severity}-${index}`}><strong>{warning.severity.toUpperCase()}:</strong> {warning.message}</li>
            ))}
          </ul>
        ) : <p>No engine warnings were returned for these accepted inputs.</p>}
      </section>

      <section>
        <h2>Model citation</h2>
        <p>{note.citation}{note.doi ? ` DOI: ${note.doi}.` : ''}</p>
      </section>

      <section>
        <h2>Estimate provenance</h2>
        <DefinitionList rows={note.provenance} />
      </section>

      <footer>
        <strong>{note.disclaimer}</strong> This note is not a prescription, medication order, or clinical recommendation.
        Verify all source data and use validated institutional systems for patient care.
      </footer>
    </article>
  );
}

export function DosingNote({
  request,
  result,
  forecast,
  forecastProvenance,
  disabled,
  forecastPending,
}: {
  request: EstimateRequest;
  result: EstimateResponse;
  forecast: Forecast | null;
  forecastProvenance: EstimateResponse['provenance'] | null;
  disabled: boolean;
  forecastPending: boolean;
}) {
  const [model, setModel] = useState<ModelInfo | null>(null);
  const [citationFailed, setCitationFailed] = useState(false);

  useEffect(() => {
    let active = true;
    api.model().then(
      (value) => {
        if (active) setModel(value);
      },
      () => {
        if (active) setCitationFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const canPrint = !disabled && !forecastPending && model != null;
  const note = canPrint ? buildDosingNote(request, result, model, forecast, forecastProvenance) : null;
  const reason = disabled
    ? 'Re-estimate the changed inputs before printing.'
    : forecastPending
      ? 'Wait for the forecast comparison to finish before printing.'
      : citationFailed
        ? 'The model citation could not be loaded. Reload the page to retry.'
        : model == null
          ? 'Loading the model citation…'
          : 'The note uses only the accepted estimate and any completed forecast.';

  return (
    <>
      <Card className="mt-5 flex flex-wrap items-center justify-between gap-3 px-5 py-4" data-testid="dosing-note-control">
        <div>
          <h2 className="text-[13px] font-semibold">Printable dosing note</h2>
          <p className="mt-1 text-xs text-muted-foreground">{reason}</p>
        </div>
        <Button onClick={() => window.print()} disabled={!canPrint}>
          <Printer aria-hidden />
          Print dosing note
        </Button>
      </Card>
      {note && createPortal(<PrintableNote note={note} />, document.body)}
    </>
  );
}
