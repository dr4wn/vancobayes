import { useState } from 'react';
import { auth } from '@/api/auth';
import { check, Notice, PasswordField, passwordRule, useForm } from '@/components/AuthForm';
import { signOut } from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FieldError } from '@/components/ui/field';
import { useAuth } from '@/lib/auth';
import { fieldId } from '@/lib/form';
import { navigate } from '@/lib/router';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function Section({ id, title, danger, children }: { id: string; title: string; danger?: boolean; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-28">
      <Card className={danger ? 'border-danger-border p-5 sm:p-6' : 'p-5 sm:p-6'}>
        <h2 id={`${id}-h`} className={danger ? 'mb-3 text-[15px] font-semibold text-danger' : 'mb-3 text-[15px] font-semibold'}>
          {title}
        </h2>
        {children}
      </Card>
    </section>
  );
}

function ChangePassword() {
  const { refresh } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState(false);
  const f = useForm();
  return (
    <form
      noValidate
      onSubmit={f.submit(async () => {
        setDone(false);
        check([
          ['current_password', !current && 'Enter your current password.'],
          ['new_password', passwordRule(next)],
          ['confirm_password', confirm !== next && 'Passwords do not match.'],
        ]);
        await auth.changePassword(current, next);
        setCurrent('');
        setNext('');
        setConfirm('');
        setDone(true);
        await refresh();
      })}
    >
      {f.feedback}
      {done && (
        <Notice tone="success" className="mb-4">
          <p role="status">Password changed. Other sessions were signed out.</p>
        </Notice>
      )}
      <PasswordField name="current_password" label="Current password" autoComplete="current-password" value={current} onChange={setCurrent} error={f.err('current_password')} />
      <PasswordField name="new_password" label="New password" autoComplete="new-password" value={next} onChange={setNext} error={f.err('new_password')} guidance />
      <PasswordField name="confirm_password" label="Confirm new password" autoComplete="new-password" value={confirm} onChange={setConfirm} error={f.err('confirm_password')} />
      <p className="mb-3 text-xs text-muted-foreground">Other devices will be signed out.</p>
      <Button type="submit" variant="primary" disabled={f.pending}>
        {f.pending ? 'Changing password…' : 'Change password'}
      </Button>
    </form>
  );
}

function Sessions({ n }: { n: number }) {
  const { refresh, setUser } = useAuth();
  const [revoked, setRevoked] = useState<number | null>(null);
  const f = useForm();
  return (
    <div>
      {f.feedback}
      <p className="text-sm">You are signed in on {plural(n, 'device', 'devices')}.</p>
      {revoked != null && (
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          Signed out of {plural(revoked, 'other session', 'other sessions')}.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          disabled={f.pending}
          onClick={f.submit(async () => {
            const r = await auth.logoutOthers();
            setRevoked(r.revoked);
            await refresh();
          })}
        >
          {f.pending ? 'Signing out…' : 'Sign out other sessions'}
        </Button>
        <Button variant="ghost" onClick={() => void signOut(setUser)}>
          Sign out of this device
        </Button>
      </div>
    </div>
  );
}

function DeleteAccount() {
  const { setUser } = useAuth();
  const [password, setPassword] = useState('');
  const [sure, setSure] = useState(false);
  const f = useForm();
  const confirmId = fieldId('confirm_delete');
  const confirmErr = f.err('confirm_delete');
  return (
    <form
      noValidate
      onSubmit={f.submit(async () => {
        check([
          ['password', !password && 'Enter your password.'],
          ['confirm_delete', !sure && 'Confirm that you understand this cannot be undone.'],
        ]);
        await auth.deleteAccount(password);
        setUser(null);
        navigate('/', { state: { flash: 'Your account was deleted.' } });
      })}
    >
      <p className="mb-4 text-[13px] leading-relaxed text-muted-foreground">
        Deletes your email, display name and all sessions. Audit records of sign-in events are kept server-side without your password or tokens.
      </p>
      {f.feedback}
      <PasswordField name="password" label="Password" autoComplete="current-password" value={password} onChange={setPassword} error={f.err('password')} />
      <div className="mb-4">
        <label className="flex items-start gap-2 text-sm">
          <input
            id={confirmId}
            type="checkbox"
            checked={sure}
            onChange={(e) => setSure(e.target.checked)}
            aria-invalid={confirmErr ? true : undefined}
            aria-describedby={confirmErr ? `${confirmId}-err` : undefined}
            className="mt-0.5 size-4 accent-[var(--danger)]"
          />
          I understand this cannot be undone
        </label>
        <FieldError id={confirmId} msg={confirmErr} />
      </div>
      <Button type="submit" disabled={f.pending} className="border-danger-border bg-danger-soft font-medium text-danger hover:bg-danger-soft hover:opacity-90">
        {f.pending ? 'Deleting account…' : 'Delete account'}
      </Button>
    </form>
  );
}

export default function Account() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <div className="mx-auto max-w-[720px] space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Account settings</h1>
      <Section id="profile" title="Profile">
        <dl className="grid gap-x-4 gap-y-2 text-[13px] sm:grid-cols-[140px_minmax(0,1fr)]">
          <dt className="text-muted-foreground">Email</dt>
          <dd className="break-all">{user.email}</dd>
          <dt className="text-muted-foreground">Display name</dt>
          <dd className="break-words">{user.display_name || '–'}</dd>
        </dl>
      </Section>
      <Section id="password" title="Change password">
        <ChangePassword />
      </Section>
      <Section id="sessions" title="Sessions">
        <Sessions n={user.active_sessions} />
      </Section>
      <Section id="delete" title="Delete account" danger>
        <DeleteAccount />
      </Section>
    </div>
  );
}
