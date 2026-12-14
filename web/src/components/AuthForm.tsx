import { Check, Eye, EyeOff, OctagonAlert } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { AuthError } from '@/api/auth';
import { ApiValidationError, type ValidationError } from '@/api/client';
import { fieldId, locKey } from '@/lib/form';
import { cn } from '@/lib/utils';
import { ErrorSummary } from './ErrorSummary';
import { Card } from './ui/card';
import { controlClass, FieldError } from './ui/field';

export const MIN_PASSWORD = 15;

// client checks reuse server error shape so one summary path renders both
export function check(rules: [field: string, msg: string | false][]) {
  const errs: ValidationError[] = rules.filter(([, m]) => m).map(([f, m]) => ({ loc: ['body', f], msg: m as string, type: 'value_error' }));
  if (errs.length) throw new ApiValidationError(errs);
}

export const passwordRule = (p: string) =>
  (p.length < MIN_PASSWORD || p.length > 256) && `Password must be ${MIN_PASSWORD} to 256 characters.`;

export function useForm() {
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<ValidationError[]>([]);
  const [failure, setFailure] = useState<AuthError | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (errors.length || failure) ref.current?.focus();
  }, [errors, failure]);

  // ref guard blocks double click before disabled state renders
  const submit = (fn: () => Promise<void>) => async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setErrors([]);
    setFailure(null);
    try {
      await fn();
    } catch (x) {
      if (x instanceof ApiValidationError) setErrors(x.detail);
      else setFailure(x instanceof AuthError ? x : new AuthError(0, 'Something went wrong. Try again.'));
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  const err = (name: string) =>
    errors
      .filter((e) => locKey(e.loc) === name)
      .map((e) => e.msg)
      .join('; ') || undefined;

  const feedback = errors.length ? (
    <ErrorSummary ref={ref} errors={errors} className="m-0 mb-4" />
  ) : failure ? (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      className="mb-4 flex items-start gap-2 rounded-md border border-danger-border bg-danger-soft px-3.5 py-3 text-[13px] focus:outline-none"
    >
      <OctagonAlert className="mt-px size-4 shrink-0 text-danger" aria-hidden />
      <p className="font-medium text-danger">{failure.message}</p>
    </div>
  ) : null;

  return { pending, err, submit, feedback, failure };
}

export function AuthCard({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={cn('mx-auto w-full px-4 py-10 sm:py-14', wide ? 'max-w-[720px]' : 'max-w-[432px]')}>
      <Card className="p-5 sm:p-6">
        <h1 className="mb-4 text-xl font-semibold tracking-tight">{title}</h1>
        {children}
      </Card>
    </div>
  );
}

const tones = {
  success: 'border-accent/30 bg-accent-soft',
  info: 'border-info-border bg-info-soft',
  warn: 'border-warn-border bg-warn-soft',
} as const;

export function Notice({ tone = 'info', children, className }: { tone?: keyof typeof tones; children: ReactNode; className?: string }) {
  return <div className={cn('rounded-md border px-3.5 py-3 text-[13px] leading-relaxed', tones[tone], className)}>{children}</div>;
}

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & {
  name: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: ReactNode;
  optional?: boolean;
};

const describedBy = (id: string, ...parts: (string | false | undefined)[]) =>
  parts
    .filter(Boolean)
    .map((p) => `${id}-${p}`)
    .join(' ') || undefined;

export function TextField({ name, label, value, onChange, error, hint, optional, className, ...props }: FieldProps) {
  const id = fieldId(name);
  return (
    <div className={cn('mb-4', className)}>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium">
        {label}
        {optional && <span className="font-normal text-muted-foreground"> (optional)</span>}
      </label>
      <input
        id={id}
        name={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error && 'err', hint != null && 'hint')}
        className={controlClass}
        {...props}
      />
      {hint != null && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      <FieldError id={id} msg={error} />
    </div>
  );
}

export const PASSWORD_GUIDANCE =
  'Use at least 15 characters. A passphrase of four or five unrelated words is easy to remember and hard to guess, for example "copper lantern tidal orbit". Spaces and any characters are fine. A password manager works too.';

export function PasswordField({
  name,
  label,
  value,
  onChange,
  error,
  autoComplete,
  guidance,
  hint,
}: Pick<FieldProps, 'name' | 'label' | 'value' | 'onChange' | 'error' | 'autoComplete' | 'hint'> & { guidance?: boolean }) {
  const [show, setShow] = useState(false);
  const id = fieldId(name);
  const ok = value.length >= MIN_PASSWORD;
  return (
    <div className="mb-4">
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium">
        {label}
      </label>
      {(guidance || hint != null) && (
        <p id={`${id}-hint`} className="mb-2 text-xs leading-relaxed text-muted-foreground">
          {guidance ? PASSWORD_GUIDANCE : hint}
        </p>
      )}
      <div className="relative">
        <input
          id={id}
          name={name}
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          spellCheck={false}
          autoCapitalize="off"
          maxLength={256}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, error && 'err', (guidance || hint != null) && 'hint', guidance && 'count')}
          className={cn(controlClass, 'pr-10')}
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-pressed={show}
          aria-controls={id}
          aria-label={`Show ${label.toLowerCase()}`}
          className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-accent"
        >
          {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
        </button>
      </div>
      {guidance && (
        <p id={`${id}-count`} className={cn('mt-1 flex items-center gap-1 text-xs tabular-nums', ok ? 'text-accent' : 'text-muted-foreground')}>
          {ok && <Check className="size-3.5" aria-hidden />}
          {ok ? `${value.length} characters, minimum met` : `${value.length} / ${MIN_PASSWORD} characters minimum`}
        </p>
      )}
      <FieldError id={id} msg={error} />
    </div>
  );
}

export const linkClass = 'font-medium text-accent underline underline-offset-2 hover:opacity-80';
