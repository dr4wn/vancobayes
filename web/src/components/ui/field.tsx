import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

export const controlClass =
  'h-9 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-sm tabular-nums text-foreground placeholder:text-muted-foreground aria-[invalid=true]:border-danger focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-0';

export function FieldError({ id, msg }: { id: string; msg?: string }) {
  return msg ? (
    <p id={`${id}-err`} className="mt-1 text-xs text-danger">
      {msg}
    </p>
  ) : null;
}

const errProps = (id: string, error?: string) => ({
  id,
  'aria-invalid': error ? true : undefined,
  'aria-describedby': error ? `${id}-err` : undefined,
});

type InputProps = InputHTMLAttributes<HTMLInputElement> & { id: string; error?: string; unit?: string };

export function Input({ id, error, unit, className, ...props }: InputProps) {
  return (
    <div className="relative">
      <input {...errProps(id, error)} className={cn(controlClass, unit && 'pr-12', className)} {...props} />
      {unit && (
        <span aria-hidden className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-muted-foreground">
          {unit}
        </span>
      )}
    </div>
  );
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & { id: string; error?: string };

export function Select({ id, error, className, ...props }: SelectProps) {
  return <select {...errProps(id, error)} className={cn(controlClass, 'pr-7', className)} {...props} />;
}

export function Field({
  id,
  label,
  unit,
  error,
  children,
  className,
}: {
  id: string;
  label: string;
  unit?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-foreground">
        {label}
        {unit && <span className="font-normal text-muted-foreground"> ({unit})</span>}
      </label>
      {children}
      <FieldError id={id} msg={error} />
    </div>
  );
}
