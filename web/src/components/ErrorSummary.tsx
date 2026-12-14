import { OctagonAlert } from 'lucide-react';
import { forwardRef } from 'react';
import type { ValidationError } from '@/api/client';
import { fieldId, locKey } from '@/lib/form';
import { cn } from '@/lib/utils';

const LABELS: Record<string, string> = {
  age_years: 'Age',
  sex: 'Sex',
  weight_kg: 'Weight',
  height_cm: 'Height',
  scr_mg_dl: 'Serum creatinine',
  scr_measured_at: 'SCr measured at',
  on_hemodialysis: 'On hemodialysis',
  start_time: 'start time',
  dose_mg: 'amount',
  infusion_duration_h: 'infusion duration',
  time: 'draw time',
  concentration_mg_l: 'concentration',
  target_auc_low: 'AUC low',
  target_auc_high: 'AUC high',
  mic_mg_l: 'MIC',
  crcl_weight_basis: 'CrCl weight basis',
  email: 'Email',
  display_name: 'Display name',
  password: 'Password',
  current_password: 'Current password',
  new_password: 'New password',
  confirm_password: 'Confirm password',
  confirm_delete: 'Confirmation',
};

// "doses.2.dose_mg" -> "Dose 3 amount"
export function describeKey(key: string) {
  const [a, b, c] = key.split('.');
  if ((a === 'doses' || a === 'levels') && b != null && /^\d+$/.test(b)) {
    return `${a === 'doses' ? 'Dose' : 'Level'} ${Number(b) + 1}${c ? ` ${LABELS[c] ?? c}` : ''}`;
  }
  if (!a) return 'Request';
  return LABELS[b ?? a] ?? key;
}

export const ErrorSummary = forwardRef<HTMLDivElement, { errors: ValidationError[]; className?: string }>(({ errors, className }, ref) => (
  <div
    ref={ref}
    tabIndex={-1}
    role="alert"
    aria-labelledby="error-summary-h"
    className={cn('m-4 mb-0 rounded-md border border-danger-border bg-danger-soft px-3.5 py-3 text-[13px] focus:outline-none', className)}
    data-testid="error-summary"
  >
    <p id="error-summary-h" className="flex items-center gap-2 font-semibold text-danger">
      <OctagonAlert className="size-4" aria-hidden />
      {errors.length === 1 ? '1 input needs attention' : `${errors.length} inputs need attention`}
    </p>
    <ul className="mt-1.5 space-y-0.5 pl-6">
      {errors.map((e, i) => {
        const key = locKey(e.loc);
        const target = (key.split('.').pop() ?? '') in LABELS ? fieldId(key) : null;
        const text = (
          <>
            <span className="font-medium">{describeKey(key)}:</span> {e.msg}
          </>
        );
        return (
          <li key={i} className="text-foreground">
            {target ? (
              <a
                href={`#${target}`}
                onClick={(ev) => {
                  ev.preventDefault();
                  document.getElementById(target)?.focus();
                }}
                className="underline decoration-danger/50 underline-offset-2 hover:decoration-danger"
              >
                {text}
              </a>
            ) : (
              text
            )}
          </li>
        );
      })}
    </ul>
  </div>
));
ErrorSummary.displayName = 'ErrorSummary';
