import { useState } from 'react';
import { auth } from '@/api/auth';
import { AuthCard, check, linkClass, Notice, TextField, useForm } from '@/components/AuthForm';
import { Button } from '@/components/ui/button';
import { Link } from '@/lib/router';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const f = useForm();

  return (
    <AuthCard title="Forgot password">
      {sent ? (
        <Notice tone="success">
          <p role="status">
            If an account exists for that address, we sent a link to reset the password. It expires in 30 minutes. Check spam if it does not
            arrive.
          </p>
        </Notice>
      ) : (
        <form
          noValidate
          onSubmit={f.submit(async () => {
            check([['email', !email.trim() && 'Enter your email address.']]);
            await auth.forgotPassword(email.trim());
            setSent(true);
          })}
        >
          <p className="mb-4 text-sm text-muted-foreground">Enter the email you signed up with and we will send a link to set a new password.</p>
          {f.feedback}
          <TextField name="email" label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} error={f.err('email')} maxLength={254} />
          <Button type="submit" variant="primary" className="w-full justify-center" disabled={f.pending}>
            {f.pending ? 'Sending…' : 'Send reset link'}
          </Button>
        </form>
      )}
      <p className="mt-5 text-[13px]">
        <Link href="/login" className={linkClass}>
          Back to sign in
        </Link>
      </p>
    </AuthCard>
  );
}
