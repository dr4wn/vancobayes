import { useEffect, useState } from 'react';
import { AuthError, auth } from '@/api/auth';
import { AuthCard, check, linkClass, Notice, PasswordField, TextField, useForm } from '@/components/AuthForm';
import { Button } from '@/components/ui/button';
import { Link, takeQueryParam } from '@/lib/router';

// read once during render, strip from url in effect; token then lives only in component state
export function useOneTimeToken() {
  const [token] = useState(() => new URLSearchParams(window.location.search).get('token'));
  useEffect(() => void takeQueryParam('token'), []);
  return token;
}

function ResendLink() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const f = useForm();
  if (sent)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        If the account still needs verifying, we sent a new link. It expires in 24 hours.
      </p>
    );
  return (
    <form
      noValidate
      onSubmit={f.submit(async () => {
        check([['email', !email.trim() && 'Enter your email address.']]);
        await auth.resendVerification(email.trim());
        setSent(true);
      })}
    >
      {f.feedback}
      <TextField name="email" label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} error={f.err('email')} maxLength={254} />
      <Button type="submit" disabled={f.pending}>
        {f.pending ? 'Sending…' : 'Request a new link'}
      </Button>
    </form>
  );
}

function NewLink({ lead }: { lead: string }) {
  return (
    <section aria-labelledby="new-link-h" className="mt-6 border-t pt-5">
      <h2 id="new-link-h" className="mb-1 text-sm font-semibold">
        Request a new link
      </h2>
      <p className="mb-3 text-[13px] text-muted-foreground">{lead}</p>
      <ResendLink />
    </section>
  );
}

export default function VerifyEmail() {
  const token = useOneTimeToken();
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const f = useForm();
  const rejected = f.failure instanceof AuthError && f.failure.status === 400;

  if (done)
    return (
      <AuthCard title="Verify email">
        <Notice tone="success">
          <p role="status">
            <span className="font-semibold">Email verified.</span> You can now sign in.
          </p>
        </Notice>
        <p className="mt-4 text-sm">
          <Link href="/login" className={linkClass}>
            Sign in
          </Link>
        </p>
      </AuthCard>
    );

  if (!token)
    return (
      <AuthCard title="Verify email">
        <p role="alert" className="text-sm font-medium text-danger">
          This link is invalid or has expired.
        </p>
        <NewLink lead="Enter your email to get a new verification link." />
      </AuthCard>
    );

  // password check stops a link from verifying an account for someone who did not choose that password
  return (
    <AuthCard title="Verify email">
      <p className="mb-4 text-sm">Confirm your password to finish creating your account.</p>
      <form
        noValidate
        onSubmit={f.submit(async () => {
          check([['password', !password && 'Enter your password.']]);
          await auth.verifyEmail(token, password);
          setDone(true);
        })}
      >
        {f.feedback}
        <PasswordField
          name="password"
          label="Password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          error={f.err('password')}
          hint="Use the password you chose when you signed up. If you didn't sign up, ignore this link."
        />
        <Button type="submit" variant="primary" className="w-full justify-center" disabled={f.pending}>
          {f.pending ? 'Verifying…' : 'Verify email'}
        </Button>
      </form>
      {rejected && <NewLink lead="If the link expired or you signed up more than once, request a new one and use the newest email." />}
    </AuthCard>
  );
}
