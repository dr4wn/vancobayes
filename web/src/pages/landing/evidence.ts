import { REPO } from '@/lib/utils';

// numbers shown on landing; source validation/report.md (2026-12-13 run, N = 2000 per scenario)
// rows: "Main results: AUC24 (posterior median)" table, columns MPE, RMSE, within ±20%, 90% PI coverage
// stress: "Stress scenarios" table, "drawn 60 min later than recorded (all)" and "HD entered as non-HD (HD only)"
// Landing.test.tsx re-reads report.md and fails if any value drifts
export const STUDY_N = 2000;

export const EVIDENCE_ROWS = [
  { scenario: 'prior only', label: 'None (prior only)', mpe: 8.9, rmse: 45.8, within20: 40.5, coverage: 90.0 },
  { scenario: '1 level (trough)', label: '1 trough', mpe: 3.9, rmse: 32.7, within20: 51.1, coverage: 88.2 },
  { scenario: '2 levels (peak + trough)', label: 'Peak + trough', mpe: 2.9, rmse: 30.7, within20: 53.6, coverage: 87.5 },
] as const;

export const STRESS = {
  late: { scenario: '2 levels, drawn 60 min later than recorded (all)', mpe: 29.1, coverage: 66.8 },
  hdAsNonHd: { scenario: '2 levels, HD entered as non-HD (HD only)', mpe: -10.6 },
} as const;

export const REPORT_URL = `${REPO}/blob/main/validation/report.md`;

// signed percent, one decimal: 8.9 -> "+8.9%", -10.6 -> "−10.6%"
export const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}%`;
