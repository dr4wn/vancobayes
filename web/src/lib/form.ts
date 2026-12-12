import type { EstimateRequest, ValidationError } from '@/api/client';
import { addHoursLocal, isoToLocal, localToIso } from './time';

export type DoseRow = { id: number; start_time: string; dose_mg: string; infusion_duration_h: string };
export type LevelRow = { id: number; time: string; concentration_mg_l: string };
export type FormState = {
  patient: {
    age_years: string;
    sex: '' | 'male' | 'female';
    weight_kg: string;
    height_cm: string;
    scr_mg_dl: string;
    scr_measured_at: string;
    on_hemodialysis: '' | 'yes' | 'no';
  };
  doses: DoseRow[];
  levels: LevelRow[];
  options: { crcl_weight_basis: 'actual' | 'ideal' | 'adjusted'; target_auc_low: string; target_auc_high: string; mic_mg_l: string };
};

let nextId = 1;
export const rowId = () => nextId++;

export const emptyDose = (): DoseRow => ({ id: rowId(), start_time: '', dose_mg: '', infusion_duration_h: '1' });
export const emptyLevel = (): LevelRow => ({ id: rowId(), time: '', concentration_mg_l: '' });

export const initialForm = (): FormState => ({
  patient: { age_years: '', sex: '', weight_kg: '', height_cm: '', scr_mg_dl: '', scr_measured_at: '', on_hemodialysis: '' },
  doses: [emptyDose()],
  levels: [],
  options: { crcl_weight_basis: 'actual', target_auc_low: '400', target_auc_high: '600', mic_mg_l: '1' },
});

export function repeatLastDose(doses: DoseRow[]): DoseRow {
  const last = doses[doses.length - 1];
  if (!last) return emptyDose();
  const prev = doses[doses.length - 2];
  const gap = prev && last.start_time && prev.start_time ? (Date.parse(last.start_time) - Date.parse(prev.start_time)) / 3600e3 : NaN;
  const interval = Number.isFinite(gap) && gap > 0 ? gap : 12;
  return { ...last, id: rowId(), start_time: last.start_time ? addHoursLocal(last.start_time, interval) : '' };
}

const str = (n: number | undefined) => (n == null ? '' : String(n));

export function fromRequest(r: EstimateRequest): FormState {
  const p = r.patient;
  return {
    patient: {
      age_years: str(p.age_years),
      sex: p.sex,
      weight_kg: str(p.weight_kg),
      height_cm: str(p.height_cm),
      scr_mg_dl: str(p.scr_mg_dl),
      scr_measured_at: isoToLocal(p.scr_measured_at),
      on_hemodialysis: p.on_hemodialysis ? 'yes' : 'no',
    },
    doses: r.doses.map((d) => ({
      id: rowId(),
      start_time: isoToLocal(d.start_time),
      dose_mg: str(d.dose_mg),
      infusion_duration_h: str(d.infusion_duration_h),
    })),
    levels: (r.levels ?? []).map((l) => ({ id: rowId(), time: isoToLocal(l.time), concentration_mg_l: str(l.concentration_mg_l) })),
    options: {
      crcl_weight_basis: r.options?.crcl_weight_basis ?? 'actual',
      target_auc_low: str(r.options?.target_auc_low ?? 400),
      target_auc_high: str(r.options?.target_auc_high ?? 600),
      mic_mg_l: str(r.options?.mic_mg_l ?? 1),
    },
  };
}

// presence checks only; ranges are the server's job (single source of truth)
export function toRequest(f: FormState): { request: EstimateRequest; errors: [] } | { request: null; errors: ValidationError[] } {
  const errors: ValidationError[] = [];
  const req = (loc: (string | number)[], v: string) => {
    if (v.trim() === '') errors.push({ loc: ['body', ...loc], msg: 'Required', type: 'missing' });
    return v;
  };
  const num = (loc: (string | number)[], v: string) => Number(req(loc, v));
  const dt = (loc: (string | number)[], v: string) => localToIso(req(loc, v));
  const p = f.patient;
  const patient = {
    age_years: num(['patient', 'age_years'], p.age_years),
    sex: req(['patient', 'sex'], p.sex) as 'male' | 'female',
    weight_kg: num(['patient', 'weight_kg'], p.weight_kg),
    height_cm: num(['patient', 'height_cm'], p.height_cm),
    scr_mg_dl: num(['patient', 'scr_mg_dl'], p.scr_mg_dl),
    scr_measured_at: dt(['patient', 'scr_measured_at'], p.scr_measured_at),
    on_hemodialysis: req(['patient', 'on_hemodialysis'], p.on_hemodialysis) === 'yes',
  };
  if (f.doses.length === 0) errors.push({ loc: ['body', 'doses'], msg: 'At least one dose is required', type: 'missing' });
  const doses = f.doses.map((d, i) => ({
    start_time: dt(['doses', i, 'start_time'], d.start_time),
    dose_mg: num(['doses', i, 'dose_mg'], d.dose_mg),
    infusion_duration_h: num(['doses', i, 'infusion_duration_h'], d.infusion_duration_h),
  }));
  const levels = f.levels.map((l, i) => ({
    time: dt(['levels', i, 'time'], l.time),
    concentration_mg_l: num(['levels', i, 'concentration_mg_l'], l.concentration_mg_l),
  }));
  const o = f.options;
  const options = {
    crcl_weight_basis: o.crcl_weight_basis,
    target_auc_low: num(['options', 'target_auc_low'], o.target_auc_low),
    target_auc_high: num(['options', 'target_auc_high'], o.target_auc_high),
    mic_mg_l: num(['options', 'mic_mg_l'], o.mic_mg_l),
  };
  if (errors.length) return { request: null, errors };
  return { request: { patient, doses, levels, options }, errors: [] };
}

// ["body","doses",2,"dose_mg"] -> "doses.2.dose_mg"
export const locKey = (loc: (string | number)[]) => loc.filter((x, i) => !(i === 0 && x === 'body')).join('.');
export const fieldId = (key: string) => `f-${key}`;
