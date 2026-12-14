import { useState } from 'react';
import { auth } from '@/api/auth';
import { AuthCard, check, linkClass, Notice, PasswordField, TextField, useForm } from '@/components/AuthForm';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { Link } from '@/lib/router';

export default function Login() {
  const { setUser } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const f = useForm();
  const resend = useForm();
  const [resent, setResent] = useState(false);

  // success sets user; route guard then redirects to sanitized ?next= or /home
  const onSubmit = f.submit(async () => {
    setResent(false);
    check([
      ['email', !email.trim() && 'Enter your email address.'],
      ['password', !password && 'Enter your password.'],
    ]);
    const { user } = await auth.login(email.trim(), password);
    setUser(user);
  });

  const unverified = f.failure?.code === 'email_unverified';

  return (
    <AuthCard title="Sign in">
      <form onSubmit={onSubmit} noValidate>
        {f.feedback}
        {unverified && (
          <div className="-mt-2 mb-4">
            {resent ? (
              <Notice tone="success">
                <p role="status">If the account still needs verifying, we sent a new link. It expires in 24 hours.</p>
              </Notice>
            ) : (
              <>
                {resend.feedback}
                <Button
                  size="sm"
                  disabled={resend.pending}
                  onClick={resend.submit(async () => {
                    await auth.resendVerification(email.trim());
                    setResent(true);
                  })}
                >
                  {resend.pending ? 'Sending…' : 'Resend verification email'}
                </Button>
              </>
            )}
          </div>
        )}
        <TextField name="email" label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} error={f.err('email')} maxLength={254} />
        <PasswordField name="password" label="Password" autoComplete="current-password" value={password} onChange={setPassword} error={f.err('password')} />
        <Button type="submit" variant="primary" className="w-full justify-center" disabled={f.pending}>
          {f.pending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <div className="mt-5 flex flex-wrap justify-between gap-2 text-[13px]">
        <Link href="/forgot-password" className={linkClass}>
          Forgot password?
        </Link>
        <Link href="/signup" className={linkClass}>
          Create an account
        </Link>
      </div>
    </AuthCard>
  );
}
