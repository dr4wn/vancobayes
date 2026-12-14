import { useState } from 'react';
import { AuthError, auth } from '@/api/auth';
import { AuthCard, check, linkClass, Notice, PasswordField, passwordRule, useForm } from '@/components/AuthForm';
import { Button } from '@/components/ui/button';
import { Link } from '@/lib/router';
import { useOneTimeToken } from './VerifyEmail';

const INVALID = 'This reset link is invalid or has expired.';

export default function ResetPassword() {
  const token = useOneTimeToken();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState(false);
  const f = useForm();
  const invalid = !token || (f.failure instanceof AuthError && f.failure.status === 400);

  if (done)
    return (
      <AuthCard title="Reset password">
        <Notice tone="success">
          <p role="status">
            <span className="font-semibold">Password changed.</span> You have been signed out everywhere. Sign in with your new password.
          </p>
        </Notice>
        <p className="mt-4 text-sm">
          <Link href="/login" className={linkClass}>
            Sign in
          </Link>
        </p>
      </AuthCard>
    );

  if (invalid)
    return (
      <AuthCard title="Reset password">
        <p role="alert" className="text-sm font-medium text-danger">
          {INVALID}
        </p>
        <p className="mt-4 text-sm">
          <Link href="/forgot-password" className={linkClass}>
            Request a new reset link
          </Link>
        </p>
      </AuthCard>
    );

  return (
    <AuthCard title="Reset password">
      <form
        noValidate
        onSubmit={f.submit(async () => {
          check([
            ['password', passwordRule(password)],
            ['confirm_password', confirm !== password && 'Passwords do not match.'],
          ]);
          await auth.resetPassword(token, password);
          setDone(true);
        })}
      >
        {f.feedback}
        <PasswordField name="password" label="New password" autoComplete="new-password" value={password} onChange={setPassword} error={f.err('password')} guidance />
        <PasswordField name="confirm_password" label="Confirm new password" autoComplete="new-password" value={confirm} onChange={setConfirm} error={f.err('confirm_password')} />
        <Button type="submit" variant="primary" className="w-full justify-center" disabled={f.pending}>
          {f.pending ? 'Saving…' : 'Set new password'}
        </Button>
      </form>
    </AuthCard>
  );
}
