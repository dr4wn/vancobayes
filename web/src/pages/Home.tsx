import { BookOpen, Calculator, ExternalLink, ShieldCheck, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { linkClass } from '@/components/AuthForm';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { useAuth } from '@/lib/auth';
import { Link } from '@/lib/router';
import { REPO } from '@/lib/utils';

export const fmtDate = (iso: string | null, time = false) => {
  if (!iso) return '–';
  const d = new Date(iso);
  return time ? d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : d.toLocaleDateString(undefined, { dateStyle: 'medium' });
};

const SAMPLES = [
  { id: 'stable', label: 'Stable renal function' },
  { id: 'aki', label: 'Acute kidney injury' },
  { id: 'hemodialysis', label: 'Hemodialysis' },
];

function Action({ icon, title, children }: { icon: ReactNode; title: ReactNode; children: ReactNode }) {
  return (
    <Card className="p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold [&_svg]:size-4 [&_svg]:text-accent">
        {icon}
        {title}
      </h3>
      <div className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{children}</div>
    </Card>
  );
}

const LEARN = [
  { href: '/#how', label: 'How Bayesian dosing works', note: 'Population prior, measured levels, individual estimate.' },
  { href: `${REPO}#validation-headline`, label: 'Validation report', note: 'Simulation study: bias, error and interval coverage.' },
  { href: `${REPO}/blob/main/docs/pk_model_spec.md`, label: 'Model specification', note: 'Goti et al. 2018 two-compartment model and its sources.' },
  { href: 'https://doi.org/10.1097/FTD.0000000000000490', label: 'Model citation', note: 'Goti V et al. Ther Drug Monit. 2018;40(2):212-221.' },
  { href: `${REPO}/blob/main/docs/dhf/hazard_analysis.md`, label: 'Hazard analysis', note: 'What errors the tool cannot catch.' },
];

export default function Home() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <div className="mx-auto max-w-[1100px] px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Welcome, {user.display_name || user.email}</h1>
      <p className="mt-1 text-sm text-muted-foreground">Your account is for this educational demo only.</p>

      <div className="mt-6 grid gap-6 min-[900px]:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <section aria-labelledby="actions-h">
            <h2 id="actions-h" className="mb-3 text-[15px] font-semibold">
              Quick actions
            </h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <Action icon={<Calculator aria-hidden />} title={<Link href="/app" className={linkClass}>Open the calculator</Link>}>
                Enter doses, levels and covariates for a synthetic case.
              </Action>
              <Action icon={<Users aria-hidden />} title="Load a sample patient">
                <ul className="space-y-1">
                  {SAMPLES.map((s) => (
                    <li key={s.id}>
                      <Link href={`/app?sample=${s.id}`} className={linkClass}>
                        {s.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </Action>
              <Action icon={<BookOpen aria-hidden />} title={<Link href="/app?panel=model" className={linkClass}>Model assumptions</Link>}>
                Parameters, sources and every UNVERIFIED item, in the model-info drawer.
              </Action>
            </div>
          </section>

          <section aria-labelledby="learn-h">
            <h2 id="learn-h" className="mb-3 text-[15px] font-semibold">
              Learn the method
            </h2>
            <Card>
              <ul className="divide-y">
                {LEARN.map((l) => {
                  const external = l.href.startsWith('http');
                  return (
                    <li key={l.label} className="px-5 py-3 text-[13px]">
                      <Link href={l.href} className={linkClass}>
                        {l.label}
                        {external && (
                          <>
                            <ExternalLink className="ml-1 inline size-3.5 align-[-2px]" aria-hidden />
                            <span className="sr-only"> (external site)</span>
                          </>
                        )}
                      </Link>
                      <p className="mt-0.5 text-muted-foreground">{l.note}</p>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </section>
        </div>

        <div className="space-y-6">
          <section aria-labelledby="acct-h">
            <Card className="p-5">
              <h2 id="acct-h" className="text-[15px] font-semibold">
                Account
              </h2>
              <dl className="mt-3 space-y-2.5 text-[13px]">
                <div>
                  <dt className="text-muted-foreground">Email</dt>
                  <dd className="flex flex-wrap items-center gap-2 break-all">
                    {user.email} {user.email_verified && <Badge tone="accent">Verified</Badge>}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Member since</dt>
                  <dd>{fmtDate(user.created_at)}</dd>
                </div>
                <div>
                  {/* api sets last_login_at at this login, so it marks session start */}
                  <dt className="text-muted-foreground">This session started</dt>
                  <dd>{fmtDate(user.last_login_at, true)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Active sessions</dt>
                  <dd>
                    <span data-testid="active-sessions">{user.active_sessions}</span>
                    {user.active_sessions > 1 && (
                      <>
                        {' · '}
                        <Link href="/account#sessions" className={linkClass}>
                          Sign out other sessions
                        </Link>
                      </>
                    )}
                  </dd>
                </div>
              </dl>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                You will be signed out after 60 minutes of inactivity, and after 12 hours at most.
              </p>
              <p className="mt-3 text-[13px]">
                <Link href="/account" className={linkClass}>
                  Account settings
                </Link>
              </p>
            </Card>
          </section>

          <section aria-labelledby="tips-h">
            <Card className="p-5">
              <h2 id="tips-h" className="flex items-center gap-2 text-[15px] font-semibold">
                <ShieldCheck className="size-4 text-accent" aria-hidden /> Security tips
              </h2>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[13px] leading-relaxed text-muted-foreground">
                <li>Use a long passphrase you do not use anywhere else, or a password manager.</li>
                <li>Never enter real patient information. The calculator is for synthetic cases only.</li>
                <li>Sign out on shared computers, and sign out other sessions if you see more than you expect.</li>
                <li>We never ask for your password by email.</li>
              </ul>
            </Card>
          </section>
        </div>
      </div>
    </div>
  );
}
