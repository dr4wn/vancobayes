import { CornerDownLeft, Loader2, Plus, Repeat, Trash2 } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Field, FieldError, Input, Select } from './ui/field';
import { emptyDose, emptyLevel, fieldId, repeatLastDose, type DoseRow, type FormState, type LevelRow } from '@/lib/form';
import { cn } from '@/lib/utils';

type Props = {
  form: FormState;
  setForm: (f: (prev: FormState) => FormState) => void;
  err: (key: string) => string | undefined;
  loading: boolean;
  onSubmit: () => void;
  summary?: ReactNode;
};

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

function Section({ id, title, aside, children }: { id: string; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="border-b px-5 py-5 last:border-b-0">
      <div className="mb-3.5 flex items-center justify-between gap-2">
        <h2 id={id} className="text-[13px] font-semibold tracking-tight">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
function RowErrors({ cols, items, extra }: { cols: number; items: [{ id: string; error?: string }, string][]; extra?: string }) {
  const shown = items.filter(([f]) => f.error);
  if (!shown.length && !extra) return null;
  return (
    <tr className="max-sm:block max-sm:pl-7">
      <td className="max-sm:hidden" />
      <td colSpan={cols} className="pb-1.5 text-xs text-danger max-sm:block">
        {shown.map(([f, label]) => (
          <p key={f.id} id={`${f.id}-err`}>
            <span className="font-medium">{label}:</span> {f.error}
          </p>
        ))}
        {extra && <p>{extra}</p>}
      </td>
    </tr>
  );
}

const th = 'pb-1.5 text-left text-xs font-medium text-muted-foreground';
// phone: rows become 2-line grids, datetime spans to right edge (fits at 320 px), remove button on line 2
const mTable = 'max-sm:block max-sm:[&>*]:block';
const mRow = 'max-sm:mb-2 max-sm:grid max-sm:grid-cols-[1.25rem_1fr_1fr_2rem] max-sm:gap-x-1.5 max-sm:gap-y-1';
const mWide = 'max-sm:col-span-3';
const mEnd = 'max-sm:col-start-4 max-sm:row-start-2';
const m2a = 'max-sm:col-start-2 max-sm:row-start-2 max-sm:pl-0';
const m2b = 'max-sm:col-start-3 max-sm:row-start-2 max-sm:pl-0';

export function InputsPanel({ form, setForm, err, loading, onSubmit, summary }: Props) {
  const p = form.patient;
  const setP = (k: keyof FormState['patient']) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, patient: { ...f.patient, [k]: e.target.value } }));
  const setO = (k: keyof FormState['options']) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, options: { ...f.options, [k]: e.target.value } }));
  const setDose = (id: number, k: keyof DoseRow, v: string) =>
    setForm((f) => ({ ...f, doses: f.doses.map((d) => (d.id === id ? { ...d, [k]: v } : d)) }));
  const setLevel = (id: number, k: keyof LevelRow, v: string) =>
    setForm((f) => ({ ...f, levels: f.levels.map((l) => (l.id === id ? { ...l, [k]: v } : l)) }));

  const pf = (k: string) => ({ id: fieldId(`patient.${k}`), error: err(`patient.${k}`) });
  const hd = pf('on_hemodialysis');

  return (
    <form
      aria-label="Patient inputs"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className="self-start rounded-lg border bg-background"
    >
      {summary}
      <Section id="patient-h" title="Patient">
        <div className="grid grid-cols-2 gap-x-3 gap-y-3.5">
          <Field {...pf('age_years')} label="Age" unit="years">
            <Input {...pf('age_years')} type="number" inputMode="decimal" value={p.age_years} onChange={setP('age_years')} unit="y" />
          </Field>
          <Field {...pf('sex')} label="Sex">
            <Select {...pf('sex')} value={p.sex} onChange={setP('sex')}>
              <option value="" disabled>
                Select
              </option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </Select>
          </Field>
          <Field {...pf('weight_kg')} label="Weight" unit="kg">
            <Input {...pf('weight_kg')} type="number" inputMode="decimal" value={p.weight_kg} onChange={setP('weight_kg')} unit="kg" />
          </Field>
          <Field {...pf('height_cm')} label="Height" unit="cm">
            <Input {...pf('height_cm')} type="number" inputMode="decimal" value={p.height_cm} onChange={setP('height_cm')} unit="cm" />
          </Field>
          <Field {...pf('scr_mg_dl')} label="Serum creatinine" unit="mg/dL">
            <Input
              {...pf('scr_mg_dl')}
              type="number"
              inputMode="decimal"
              step="0.1"
              value={p.scr_mg_dl}
              onChange={setP('scr_mg_dl')}
              unit="mg/dL"
            />
          </Field>
          <Field id={fieldId('options.crcl_weight_basis')} label="CrCl weight basis" className="max-sm:col-span-2">
            <Select
              id={fieldId('options.crcl_weight_basis')}
              aria-describedby="crcl-basis-hint"
              value={form.options.crcl_weight_basis}
              onChange={setO('crcl_weight_basis')}
            >
              <option value="actual">Actual body weight</option>
              <option value="ideal">Ideal body weight</option>
              <option value="adjusted">Adjusted body weight</option>
            </Select>
            <p id="crcl-basis-hint" className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Badge tone="warn">assumption</Badge> actual-weight default is unverified
            </p>
          </Field>
          <Field {...pf('scr_measured_at')} label="SCr measured at" unit="local" className="col-span-2 xl:col-span-1">
            <Input
              {...pf('scr_measured_at')}
              type="datetime-local"
              className="px-2 text-[13px]"
              value={p.scr_measured_at}
              onChange={setP('scr_measured_at')}
            />
          </Field>
          <fieldset aria-invalid={hd.error ? true : undefined} aria-describedby={hd.error ? `${hd.id}-err` : undefined}>
            <legend className="mb-1.5 text-[13px] font-medium">
              On hemodialysis <span className="font-normal text-muted-foreground">(required)</span>
            </legend>
            <div className={cn('grid h-9 grid-cols-2 rounded-md border border-input p-0.5', hd.error && 'border-danger')}>
              {(['no', 'yes'] as const).map((v, i) => (
                <label
                  key={v}
                  className="relative flex cursor-pointer items-center justify-center rounded text-sm text-muted-foreground has-[:checked]:bg-surface has-[:checked]:font-medium has-[:checked]:text-foreground has-[:checked]:ring-1 has-[:checked]:ring-border has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent"
                >
                  <input
                    id={i === 0 ? hd.id : undefined}
                    type="radio"
                    name="on_hemodialysis"
                    value={v}
                    checked={p.on_hemodialysis === v}
                    onChange={setP('on_hemodialysis')}
                    className="sr-only"
                  />
                  {v === 'yes' ? 'Yes' : 'No'}
                </label>
              ))}
            </div>
            <FieldError id={hd.id} msg={hd.error} />
          </fieldset>
        </div>
      </Section>

      <Section
        id="doses-h"
        title="Dosing history"
        aside={<span className="text-xs tabular-nums text-muted-foreground">{plural(form.doses.length, 'dose')}</span>}
      >
        <FieldError id={fieldId('doses')} msg={err('doses')} />
        <table className={cn('w-full table-fixed border-separate border-spacing-x-0 border-spacing-y-1 text-[13px]', mTable)}>
          <thead>
            <tr className={mRow}>
              <th className={cn(th, 'w-5')}>
                <span className="sr-only">Row</span>#
              </th>
              <th className={cn(th, mWide)}>Start (local)</th>
              <th className={cn(th, 'w-[76px] pl-1.5', m2a, 'max-sm:pb-0')}>Dose (mg)</th>
              <th className={cn(th, 'w-[60px] pl-1.5', m2b, 'max-sm:pb-0')}>Inf. (h)</th>
              <th className={cn(th, 'w-8', mEnd)}>
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {form.doses.map((d, i) => {
              const k = (f: string) => ({ id: fieldId(`doses.${i}.${f}`), error: err(`doses.${i}.${f}`) });
              const rowErr = err(`doses.${i}`);
              return (
                <Fragment key={d.id}>
                  <tr className={cn('align-top', mRow)}>
                    <td className="pt-2 text-xs tabular-nums text-muted-foreground">{i + 1}</td>
                    <td className={mWide}>
                      <Input
                        {...k('start_time')}
                        aria-label={`Dose ${i + 1} start time`}
                        type="datetime-local"
                        className="px-2 text-[13px]"
                        value={d.start_time}
                        onChange={(e) => setDose(d.id, 'start_time', e.target.value)}
                      />
                    </td>
                    <td className={cn('pl-1.5', m2a)}>
                      <Input
                        {...k('dose_mg')}
                        aria-label={`Dose ${i + 1} amount in mg`}
                        type="number"
                        inputMode="decimal"
                        className="px-2 text-[13px]"
                        value={d.dose_mg}
                        onChange={(e) => setDose(d.id, 'dose_mg', e.target.value)}
                      />
                    </td>
                    <td className={cn('pl-1.5', m2b)}>
                      <Input
                        {...k('infusion_duration_h')}
                        aria-label={`Dose ${i + 1} infusion duration in hours`}
                        type="number"
                        inputMode="decimal"
                        step="0.25"
                        className="px-2 text-[13px]"
                        value={d.infusion_duration_h}
                        onChange={(e) => setDose(d.id, 'infusion_duration_h', e.target.value)}
                      />
                    </td>
                    <td className={cn('text-right', mEnd)}>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove dose ${i + 1}`}
                        disabled={form.doses.length === 1}
                        onClick={() => setForm((f) => ({ ...f, doses: f.doses.filter((x) => x.id !== d.id) }))}
                        className="text-muted-foreground"
                      >
                        <Trash2 />
                      </Button>
                    </td>
                  </tr>
                  <RowErrors
                    cols={4}
                    items={[
                      [k('start_time'), 'Start'],
                      [k('dose_mg'), 'Dose'],
                      [k('infusion_duration_h'), 'Infusion'],
                    ]}
                    extra={rowErr}
                  />
                </Fragment>
              );
            })}
          </tbody>
        </table>
        <div className="mt-2 flex gap-2">
          <Button size="sm" onClick={() => setForm((f) => ({ ...f, doses: [...f.doses, emptyDose()] }))}>
            <Plus /> Add dose
          </Button>
          <Button size="sm" onClick={() => setForm((f) => ({ ...f, doses: [...f.doses, repeatLastDose(f.doses)] }))}>
            <Repeat /> Repeat last dose
          </Button>
        </div>
      </Section>

      <Section
        id="levels-h"
        title="Measured levels"
        aside={<span className="text-xs tabular-nums text-muted-foreground">{plural(form.levels.length, 'level')}</span>}
      >
        {form.levels.length === 0 ? (
          <p className="rounded-md border border-dashed px-3 py-3 text-[13px] text-muted-foreground">
            No levels entered. The estimate will use the population prior only.
          </p>
        ) : (
          <table className={cn('w-full table-fixed border-separate border-spacing-x-0 border-spacing-y-1 text-[13px]', mTable)}>
            <thead>
              <tr className={mRow}>
                <th className={cn(th, 'w-5')}>
                  <span className="sr-only">Row</span>#
                </th>
                <th className={cn(th, mWide)}>Drawn at (local)</th>
                <th className={cn(th, 'w-[120px] pl-2', m2a, 'max-sm:pb-0')}>Conc. (mg/L)</th>
                <th className={cn(th, 'w-8', mEnd)}>
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {form.levels.map((l, i) => {
                const k = (f: string) => ({ id: fieldId(`levels.${i}.${f}`), error: err(`levels.${i}.${f}`) });
                return (
                  <Fragment key={l.id}>
                    <tr className={cn('align-top', mRow)}>
                      <td className="pt-2 text-xs tabular-nums text-muted-foreground">{i + 1}</td>
                      <td className={mWide}>
                        <Input
                          {...k('time')}
                          aria-label={`Level ${i + 1} draw time`}
                          type="datetime-local"
                          className="px-2 text-[13px]"
                          value={l.time}
                          onChange={(e) => setLevel(l.id, 'time', e.target.value)}
                        />
                      </td>
                      <td className={cn('pl-2', m2a)}>
                        <Input
                          {...k('concentration_mg_l')}
                          aria-label={`Level ${i + 1} concentration in mg/L`}
                          type="number"
                          inputMode="decimal"
                          step="0.1"
                          className="px-2 text-[13px]"
                          value={l.concentration_mg_l}
                          onChange={(e) => setLevel(l.id, 'concentration_mg_l', e.target.value)}
                        />
                      </td>
                      <td className={cn('text-right', mEnd)}>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove level ${i + 1}`}
                          onClick={() => setForm((f) => ({ ...f, levels: f.levels.filter((x) => x.id !== l.id) }))}
                          className="text-muted-foreground"
                        >
                          <Trash2 />
                        </Button>
                      </td>
                    </tr>
                    <RowErrors
                      cols={3}
                      items={[
                        [k('time'), 'Drawn at'],
                        [k('concentration_mg_l'), 'Concentration'],
                      ]}
                      extra={err(`levels.${i}`)}
                    />
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="mt-2">
          <Button size="sm" onClick={() => setForm((f) => ({ ...f, levels: [...f.levels, emptyLevel()] }))}>
            <Plus /> Add level
          </Button>
        </div>
      </Section>

      <section aria-label="Target options" className="border-b px-5 py-4">
        <details
          className="group"
          open={['options.target_auc_low', 'options.target_auc_high', 'options.mic_mg_l'].some((k) => err(k)) || undefined}
        >
          <summary className="flex cursor-pointer list-none items-center justify-between rounded text-[13px] font-semibold [&::-webkit-details-marker]:hidden">
            Target options
            <span className="text-xs font-normal tabular-nums text-muted-foreground">
              AUC24/MIC {form.options.target_auc_low}–{form.options.target_auc_high} · MIC {form.options.mic_mg_l}
            </span>
          </summary>
          <div className="mt-3.5 grid grid-cols-3 gap-3">
            {(
              [
                ['target_auc_low', 'AUC24/MIC low', 'h'],
                ['target_auc_high', 'AUC24/MIC high', 'h'],
                ['mic_mg_l', 'MIC', 'mg/L'],
              ] as const
            ).map(([k, label, unit]) => {
              const id = fieldId(`options.${k}`);
              return (
                <Field key={k} id={id} label={label} unit={unit} error={err(`options.${k}`)}>
                  <Input id={id} error={err(`options.${k}`)} type="number" inputMode="decimal" value={form.options[k]} onChange={setO(k)} />
                </Field>
              );
            })}
          </div>
        </details>
      </section>

      <div className="flex items-center gap-3 px-5 py-4">
        <Button type="submit" variant="primary" className="flex-1 justify-center" disabled={loading}>
          {loading && <Loader2 className="animate-spin" aria-hidden />}
          {loading ? 'Estimating' : 'Estimate'}
        </Button>
        <kbd className="hidden items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground sm:inline-flex">
          {isMac ? '⌘' : 'Ctrl'} <CornerDownLeft className="size-3" aria-label="Enter" />
        </kbd>
      </div>
    </form>
  );
}
