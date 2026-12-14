import { TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { auth } from '@/api/auth';
import { AuthCard, check, linkClass, Notice, PasswordField, passwordRule, TextField, useForm } from '@/components/AuthForm';
import { Button } from '@/components/ui/button';
import { Link } from '@/lib/router';

const RESEND_WAIT = 60;

export function PatientDataNote() {
  return (
    <Notice tone="warn" className="mb-4 flex gap-2">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
      <p>
        <span className="font-semibold">Do not use this tool with patient information.</span> Educational demo. Your account holds only your
        email and sign-in records.
      </p>
    </Notice>
  );
}

// same screen for new and already registered emails (REQ-055)
function CheckEmail({ email }: { email: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [wait, setWait] = useState(RESEND_WAIT);
  const [sent, setSent] = useState(false);
  const f = useForm();
  useEffect(() => heading.current?.focus(), []);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  return (
    <AuthCard title="Create account">
      <h2 ref={heading} tabIndex={-1} className="mb-2 text-base font-semibold focus:outline-none">
        Check your email.
      </h2>
      <p className="text-sm leading-relaxed text-muted-foreground">
        If this address can be used for an account, we sent a link to verify it. The link expires in 24 hours.
      </p>
      <div className="mt-4">
        {f.feedback}
        {sent && <p role="status" className="mb-2 text-[13px] text-muted-foreground">Sent again, if the address can be used.</p>}
        <Button
          size="sm"
          disabled={f.pending || wait > 0}
          onClick={f.submit(async () => {
            await auth.resendVerification(email);
            setSent(true);
            setWait(RESEND_WAIT);
          })}
        >
          {f.pending ? 'Sending…' : wait > 0 ? `Resend email (${wait} s)` : 'Resend email'}
        </Button>
      </div>
      <p className="mt-5 text-[13px]">
        Already verified?{' '}
        <Link href="/login" className={linkClass}>
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}

export default function Signup() {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const f = useForm();

  const onSubmit = f.submit(async () => {
    const e = email.trim();
    check([
      ['email', (!e && 'Enter your email address.') || (!/^[^\s@]+@[^\s@]+$/.test(e) && 'Enter a valid email address.')],
      ['display_name', name.trim().length > 80 && 'Display name must be 80 characters or fewer.'],
      ['password', passwordRule(password)],
      ['confirm_password', confirm !== password && 'Passwords do not match.'],
    ]);
    await auth.signup({ email: e, password, ...(name.trim() && { display_name: name.trim() }) });
    setDone(e);
  });

  if (done) return <CheckEmail email={done} />;

  return (
    <AuthCard title="Create account">
      <PatientDataNote />
      <form onSubmit={onSubmit} noValidate>
        {f.feedback}
        <TextField name="email" label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} error={f.err('email')} maxLength={254} />
        <TextField
          name="display_name"
          label="Display name"
          optional
          autoComplete="nickname"
          value={name}
          onChange={setName}
          error={f.err('display_name')}
          hint="Shown only to you."
          maxLength={80}
        />
        <PasswordField name="password" label="Password" autoComplete="new-password" value={password} onChange={setPassword} error={f.err('password')} guidance />
        <PasswordField name="confirm_password" label="Confirm password" autoComplete="new-password" value={confirm} onChange={setConfirm} error={f.err('confirm_password')} />
        <Button type="submit" variant="primary" className="w-full justify-center" disabled={f.pending}>
          {f.pending ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
      <p className="mt-5 text-[13px]">
        Already have an account?{' '}
        <Link href="/login" className={linkClass}>
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}
