import { CircleCheck, OctagonAlert, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { controlClass } from '@/components/ui/field';
import { Link } from '@/lib/router';
import { cn } from '@/lib/utils';

// limits from api/openapi.yaml ContactRequest (name <= 120, email <= 254, message 10-5000)
export const LIMITS = { name: 120, email: 254, messageMin: 10, messageMax: 5000 } as const;

// Retry-After is delta-seconds or an http date
export function retryAfterSeconds(h: string | null): number | null {
  if (!h) return null;
  const n = Number(h);
  if (Number.isFinite(n)) return Math.max(0, Math.ceil(n));
  const t = Date.parse(h);
  return Number.isNaN(t) ? null : Math.max(0, Math.ceil((t - Date.now()) / 1000));
}

type Key = 'name' | 'email' | 'message';
type Fields = Record<Key, string>;
type Errors = Partial<Record<Key, string>>;

const LABEL: Record<Key, string> = { name: 'Name', email: 'Email', message: 'Message' };
const id = (k: Key) => `contact-${k}`;

export function validate(f: Fields): Errors {
  const e: Errors = {};
  const name = f.name.trim();
  const email = f.email.trim();
  const msg = f.message.trim();
  if (!name) e.name = 'Enter your name.';
  else if (name.length > LIMITS.name) e.name = `Name must be ${LIMITS.name} characters or fewer.`;
  if (!email) e.email = 'Enter your email address.';
  else if (email.length > LIMITS.email) e.email = `Email must be ${LIMITS.email} characters or fewer.`;
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) e.email = 'Enter an email address like name@example.com.';
  if (msg.length < LIMITS.messageMin) e.message = `Message must be at least ${LIMITS.messageMin} characters.`;
  else if (msg.length > LIMITS.messageMax) e.message = `Message must be ${LIMITS.messageMax} characters or fewer.`;
  return e;
}

type Result = { ok: true } | { ok: false; errors?: Errors; error?: string };

// 422 detail is fastapi [{loc, msg}]; last loc segment names the field
async function send(f: Fields, website: string): Promise<Result> {
  let res: Response;
  try {
    res = await fetch('/api/contact', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({ name: f.name.trim(), email: f.email.trim(), message: f.message.trim(), website }),
    });
  } catch {
    return { ok: false, error: 'Could not send. Check your connection and try again.' };
  }
  if (res.ok) return { ok: true };
  if (res.status === 429) {
    const s = retryAfterSeconds(res.headers.get('Retry-After'));
    const when = s == null ? 'later' : s < 60 ? `in ${s} second${s === 1 ? '' : 's'}` : `in ${Math.ceil(s / 60)} minute${Math.ceil(s / 60) === 1 ? '' : 's'}`;
    return { ok: false, error: `Too many messages from this connection. Please try again ${when}.` };
  }
  const body = (await res.json().catch(() => ({}))) as { detail?: unknown };
  if (res.status === 422 && Array.isArray(body.detail)) {
    const errors: Errors = {};
    const other: string[] = [];
    for (const d of body.detail as { loc?: unknown[]; msg?: unknown }[]) {
      const k = d.loc?.[d.loc.length - 1];
      const msg = typeof d.msg === 'string' ? d.msg : 'Invalid value.';
      if (k === 'name' || k === 'email' || k === 'message') errors[k] ??= msg;
      else other.push(msg);
    }
    return { ok: false, errors, error: other.length ? other.join(' ') : undefined };
  }
  return { ok: false, error: 'Something went wrong on the server. Your message was not sent; please try again later.' };
}

function Sent() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="status"
      aria-labelledby="sent-h"
      className="rounded-lg border border-accent/30 bg-accent-soft p-5 focus:outline-none focus-visible:outline-2 sm:p-6"
      data-testid="contact-sent"
    >
      <h2 id="sent-h" className="flex items-center gap-2 text-[17px] font-semibold">
        <CircleCheck className="size-5 text-accent" aria-hidden />
        Message sent.
      </h2>
      <p className="mt-2 text-sm leading-relaxed">
        Thanks. Replies come from a person, when time allows; there is no guaranteed response time. If you do not hear back, the message
        was still received.
      </p>
      <p className="mt-4 text-sm">
        <Link href="/app" className="font-medium text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent">
          Back to the calculator
        </Link>
      </p>
    </div>
  );
}

export default function Contact() {
  const [f, setF] = useState<Fields>({ name: '', email: '', message: '' });
  const [website, setWebsite] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const summaryRef = useRef<HTMLDivElement>(null);
  const [focusSummary, setFocusSummary] = useState(0);

  useEffect(() => {
    if (focusSummary) summaryRef.current?.focus();
  }, [focusSummary]);

  const set = (k: Key) => (e: { target: { value: string } }) => {
    setF((p) => ({ ...p, [k]: e.target.value }));
    if (errors[k]) setErrors((p) => ({ ...p, [k]: undefined }));
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (status === 'sending') return;
    const v = validate(f);
    setFormError(null);
    setErrors(v);
    if (Object.keys(v).length) {
      setFocusSummary((n) => n + 1);
      return;
    }
    setStatus('sending');
    const r = await send(f, website);
    if (r.ok) {
      setStatus('sent');
      return;
    }
    setStatus('idle');
    setErrors(r.errors ?? {});
    setFormError(r.error ?? null);
    setFocusSummary((n) => n + 1);
  }

  const listed = (Object.keys(LABEL) as Key[]).filter((k) => errors[k]);
  const count = f.message.trim().length;
  const describedBy = (k: Key, ...extra: string[]) => [...extra, errors[k] && `${id(k)}-err`].filter(Boolean).join(' ') || undefined;
  const err = (k: Key) =>
    errors[k] ? (
      <p id={`${id(k)}-err`} className="mt-1.5 text-xs text-danger">
        {errors[k]}
      </p>
    ) : null;
  const label = (k: Key) => (
    <label htmlFor={id(k)} className="mb-1.5 block text-[13px] font-medium">
      {LABEL[k]}
    </label>
  );

  return (
    <section aria-labelledby="contact-h" className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6 sm:py-16">
      <h1 id="contact-h" className="text-3xl font-semibold tracking-tight">
        Contact
      </h1>
      <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
        Questions about the method, bug reports, feedback on the documentation, or anything about the project.
      </p>

      <div role="note" aria-label="Patient information warning" className="mt-6 flex gap-3 rounded-lg border border-warn-border bg-warn-soft p-4">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warn" aria-hidden />
        <p className="text-sm leading-relaxed">
          <strong className="font-semibold text-warn">Do not include patient information.</strong> This site cannot answer clinical
          questions or give dosing advice for a real patient. For a patient, contact your pharmacy or the treating team.
        </p>
      </div>

      <div className="mt-8">
        {status === 'sent' ? (
          <Sent />
        ) : (
          <Card className="p-5 sm:p-6">
            <form noValidate onSubmit={onSubmit} aria-label="Contact form" className="relative space-y-5">
              {(listed.length > 0 || formError) && (
                <div
                  ref={summaryRef}
                  tabIndex={-1}
                  role="alert"
                  aria-labelledby="contact-err-h"
                  className="rounded-md border border-danger-border bg-danger-soft px-3.5 py-3 text-[13px] focus:outline-none"
                  data-testid="contact-error"
                >
                  <p id="contact-err-h" className="flex items-center gap-2 font-semibold text-danger">
                    <OctagonAlert className="size-4 shrink-0" aria-hidden />
                    {listed.length ? (listed.length === 1 ? '1 field needs attention' : `${listed.length} fields need attention`) : 'Message not sent'}
                  </p>
                  {formError && <p className="mt-1.5 pl-6 text-foreground">{formError}</p>}
                  {listed.length > 0 && (
                    <ul className="mt-1.5 space-y-0.5 pl-6">
                      {listed.map((k) => (
                        <li key={k}>
                          <a
                            href={`#${id(k)}`}
                            onClick={(ev) => {
                              ev.preventDefault();
                              document.getElementById(id(k))?.focus();
                            }}
                            className="underline decoration-danger/50 underline-offset-2 hover:decoration-danger"
                          >
                            <span className="font-medium">{LABEL[k]}:</span> {errors[k]}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div>
                {label('name')}
                <input
                  id={id('name')}
                  name="name"
                  autoComplete="name"
                  required
                  value={f.name}
                  onChange={set('name')}
                  aria-invalid={errors.name ? true : undefined}
                  aria-describedby={describedBy('name')}
                  className={cn(controlClass, 'text-base sm:text-sm')}
                />
                {err('name')}
              </div>

              <div>
                {label('email')}
                <input
                  id={id('email')}
                  name="email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  spellCheck={false}
                  required
                  value={f.email}
                  onChange={set('email')}
                  aria-invalid={errors.email ? true : undefined}
                  aria-describedby={describedBy('email', 'contact-email-hint')}
                  className={cn(controlClass, 'text-base sm:text-sm')}
                />
                <p id="contact-email-hint" className="mt-1.5 text-xs text-muted-foreground">
                  Used only to reply.
                </p>
                {err('email')}
              </div>

              <div>
                {label('message')}
                <textarea
                  id={id('message')}
                  name="message"
                  required
                  rows={7}
                  value={f.message}
                  onChange={set('message')}
                  aria-invalid={errors.message ? true : undefined}
                  aria-describedby={describedBy('message', 'contact-message-hint', 'contact-message-count')}
                  className={cn(controlClass, 'h-auto min-h-36 text-base sm:text-sm resize-y py-2 leading-relaxed tabular-nums')}
                />
                <div className="mt-1.5 flex items-start justify-between gap-4 text-xs text-muted-foreground">
                  <p id="contact-message-hint">For bugs, include what you entered (synthetic data only) and what you expected.</p>
                  <p id="contact-message-count" className={cn('shrink-0 tabular-nums', count > LIMITS.messageMax && 'font-medium text-danger')}>
                    {count} / {LIMITS.messageMax}
                  </p>
                </div>
                {err('message')}
              </div>

              {/* honeypot: off-screen, out of tab order and accessibility tree; humans leave it empty */}
              <div aria-hidden="true" className="absolute top-0 -left-[10000px] h-px w-px overflow-hidden">
                <input type="text" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
              </div>

              <Button type="submit" variant="primary" disabled={status === 'sending'} className="w-full justify-center sm:w-auto">
                {status === 'sending' ? 'Sending…' : 'Send message'}
              </Button>
            </form>
          </Card>
        )}
      </div>
    </section>
  );
}
