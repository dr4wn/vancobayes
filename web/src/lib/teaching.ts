import type { EstimateRequest } from '@/api/client';

export const fields = ['Level 2 draw time (UTC)', 'Level 2 concentration', 'Hemodialysis'] as const;

export function teachingCases(sample: EstimateRequest) {
  const renal = { ...sample, patient: { ...sample.patient, scr_mg_dl: 3 } };
  const changeLevel = (change: Partial<NonNullable<EstimateRequest['levels']>[number]>) => ({
    ...sample,
    levels: sample.levels!.map((level, i) => i === 1 ? { ...level, ...change } : level),
  });
  const level = sample.levels![1]!;
  return [
    {
      source: sample,
      entered: changeLevel({ time: new Date(Date.parse(level.time) - 3 * 3600_000).toISOString() }),
      answer: 0,
      why: 'The draw was entered three hours early. That puts it before the last infusion instead of after it. Check the collection time against the administration record.',
    },
    {
      source: renal,
      entered: { ...renal, patient: { ...renal.patient, on_hemodialysis: true } },
      answer: 2,
      why: 'The entry incorrectly marks hemodialysis as active. At an SCr of 3 mg/dL the mismatch check cannot distinguish the two states. The model uses this flag for clearance and central volume.',
    },
    {
      source: sample,
      entered: changeLevel({ concentration_mg_l: level.concentration_mg_l * 2 }),
      answer: 1,
      why: 'The second concentration was doubled. The fit can absorb a transcription error by changing the estimated parameters. Check the value and units against the lab report.',
    },
  ];
}

export type Exercise = ReturnType<typeof teachingCases>[number];
