import {
  ArrowRight,
  BookOpenCheck,
  ChevronDown,
  ClipboardList,
  Code2,
  FileCheck2,
  FlaskConical,
  GraduationCap,
  Info,
  ListOrdered,
  Pill,
  TriangleAlert,
  Waves,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { STATIC_DEMO } from '@/api/client';
import { Link } from '@/lib/router';
import { cn, REPO } from '@/lib/utils';
import { EVIDENCE_ROWS, REPORT_URL, STRESS, STUDY_N, signed } from './landing/evidence';

const cta = 'inline-flex h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium transition-colors [&_svg]:size-4';
const primary = cn(cta, 'bg-accent text-accent-foreground hover:opacity-90');
const outline = cn(cta, 'border border-input bg-background text-foreground hover:bg-surface');
const textLink = 'font-medium text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent';
const wrap = 'mx-auto w-full max-w-6xl px-4 sm:px-6';

function Section({ id, title, intro, children, className }: { id: string; title: string; intro?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className={cn('scroll-mt-28 py-12 sm:py-16', className)}>
      <div className={wrap}>
        <h2 id={`${id}-h`} className="text-2xl font-semibold tracking-tight text-balance sm:text-[28px]">
          {title}
        </h2>
        {intro && <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-muted-foreground">{intro}</p>}
        <div className="mt-8">{children}</div>
      </div>
    </section>
  );
}

function Screenshot() {
  // one alt fits both crops (narrow crop drops inputs and regimen table)
  const alt =
    'Calculator results for a synthetic patient: AUC24 579 mg·h/L with 90% interval 408–933, and the concentration-time chart with its 90% band, prior curve and observed levels';
  // theme follows html.dark (toggle), not prefers-color-scheme, so two pictures switched by css; lazy keeps hidden one from loading
  return (
    <div className="overflow-hidden rounded-xl border bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_40px_-12px_rgba(0,0,0,0.18)]">
      {(['light', 'dark'] as const).map((t) => (
        <picture key={t} className={t === 'light' ? 'block dark:hidden' : 'hidden dark:block'}>
          <source media="(max-width: 639px)" srcSet={`${import.meta.env.BASE_URL}marketing/results-stable-${t}-narrow.webp`} width={900} height={556} />
          <img
            src={`${import.meta.env.BASE_URL}marketing/results-stable-${t}.webp`}
            width={1440}
            height={980}
            alt={alt}
            loading="lazy"
            decoding="async"
            className="block h-auto w-full"
            data-testid={`hero-shot-${t}`}
          />
        </picture>
      ))}
    </div>
  );
}

function Hero() {
  return (
    <section aria-labelledby="hero-h" className="border-b bg-surface/60">
      <div className={cn(wrap, 'pt-12 pb-14 sm:pt-20 sm:pb-20')}>
        <div className="max-w-3xl">
          <p className="text-[13px] font-medium text-muted-foreground">Educational demo · Bayesian therapeutic drug monitoring</p>
          <h1 id="hero-h" className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-4xl lg:text-[44px] lg:leading-[1.1]">
            Estimate vancomycin AUC24 from measured levels, and see how uncertain the estimate is.
          </h1>
          <p className="mt-5 text-base leading-relaxed text-muted-foreground sm:text-[17px]">
            VancoBayes updates a published population model (Goti et al. 2018) with a patient&rsquo;s doses and levels. It shows the
            individual AUC24 with a 90% interval, the concentration-time curve, and candidate regimens ranked by the probability of
            reaching AUC24 400–600. Built to learn and teach the method. Not for clinical use.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href="/app" className={primary}>
              Open the calculator
              <ArrowRight aria-hidden />
            </Link>
            {!STATIC_DEMO && (
              <Link href="/signup" className={outline}>
                Create account
              </Link>
            )}
          </div>
          <p className="mt-4 text-[13px] text-muted-foreground">
            No account needed to use the calculator.{' '}
            <a href="#evidence" className={textLink}>
              See how it was validated
            </a>
          </p>
        </div>
        <div className="mt-12 sm:mt-14">
          <Screenshot />
          <p className="mt-3 text-xs text-muted-foreground">Synthetic patient &ldquo;stable renal function&rdquo;, trough and peak entered.</p>
        </div>
      </div>
    </section>
  );
}

const AUDIENCE = [
  { icon: GraduationCap, title: 'Pharmacy and medical students', text: 'learning how Bayesian dosing turns a level into an AUC.' },
  { icon: Pill, title: 'Pharmacists and clinicians', text: 'who want to see the method laid open, assumptions included.' },
  { icon: Code2, title: 'Engineers and reviewers', text: 'looking at how a SaMD-style project is built, tested and documented.' },
];

function Audience() {
  return (
    <Section id="audience" title="Who it is for">
      <ul className="grid gap-4 sm:grid-cols-3">
        {AUDIENCE.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex gap-3 rounded-lg border bg-background p-4">
            <Icon className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
            <p className="text-sm leading-relaxed">
              <span className="font-medium">{title}</span> <span className="text-muted-foreground">{text}</span>
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-muted-foreground">
        Not for patients, and not for dosing real patients.
      </p>
    </Section>
  );
}

const STEPS = [
  {
    title: 'Enter the case',
    text: 'Age, sex, weight, height, serum creatinine, dialysis status, the doses actually given and any measured levels with their draw times. Or load one of three synthetic patients.',
  },
  {
    title: 'The model updates',
    text: 'The Goti 2018 two-compartment population model is the prior. A maximum a posteriori fit to the levels, refined by sampling-importance-resampling, gives individual clearance and volumes with their uncertainty.',
  },
  {
    title: 'Read the result',
    text: 'Steady-state AUC24 with its 90% interval, the predicted curve against the observed levels, a loading-dose suggestion and up to 12 maintenance regimens ranked by probability of target attainment (PTA).',
  },
];

function HowItWorks() {
  return (
    <Section id="how" title="How it works" className="border-t">
      <ol className="grid gap-4 md:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.title} className="rounded-lg border bg-background p-5">
            <span aria-hidden className="flex size-7 items-center justify-center rounded-full bg-accent-soft text-[13px] font-semibold text-accent">
              {i + 1}
            </span>
            <h3 className="mt-4 text-[15px] font-semibold">
              <span className="sr-only">Step {i + 1}: </span>
              {s.title}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.text}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}

const FEATURES = [
  {
    icon: Waves,
    title: 'Uncertainty, not a single number',
    text: 'AUC24, clearance, V1 and half-life each carry a 90% interval. The chart shades the band around the posterior median and shows the prior for comparison.',
  },
  {
    icon: ListOrdered,
    title: 'Regimens ranked by PTA',
    text: 'Up to 12 intermittent regimens (250–3000 mg, q8h to q48h) with predicted AUC24, peak, trough and the probability that AUC24/MIC lands in the target range.',
  },
  {
    icon: TriangleAlert,
    title: 'Warnings when inputs look wrong',
    text: 'Flags weight or CrCl outside the studied population, levels drawn during an infusion, stale creatinine, dialysis/creatinine mismatch, poor fit and prior-only estimates.',
  },
  {
    icon: BookOpenCheck,
    title: 'Assumptions in the open',
    text: 'The model-info drawer lists every parameter with its source. Values that could not be confirmed against the original paper are marked UNVERIFIED.',
  },
  {
    icon: FlaskConical,
    title: 'Three synthetic cases',
    text: 'Stable renal function, acute kidney injury and intermittent hemodialysis, one click each.',
  },
  {
    icon: FileCheck2,
    title: 'Documented like a device',
    text: 'A mock design history file: intended use, IEC 62304 software safety class, ISO 14971 hazard analysis, and requirements traced to passing tests.',
  },
];

function Features() {
  return (
    <Section id="features" title="What you get" className="border-t">
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map(({ icon: Icon, title, text }) => (
          <li key={title} className="rounded-lg border bg-background p-5">
            <div className="flex size-9 items-center justify-center rounded-md border bg-surface text-accent">
              <Icon className="size-[18px]" aria-hidden />
            </div>
            <h3 className="mt-4 text-[15px] font-semibold">{title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{text}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

const [prior, one, two] = EVIDENCE_ROWS;
type Row = (typeof EVIDENCE_ROWS)[number];
const METRICS: [string, (r: Row) => string, boolean?][] = [
  ['Mean error (bias)', (r) => signed(r.mpe)],
  ['RMSE', (r) => `${r.rmse.toFixed(1)}%`, true],
  ['Within ±20% of true', (r) => `${r.within20.toFixed(1)}%`],
  ['True value inside 90% interval', (r) => `${r.coverage.toFixed(1)}%`],
];

function Evidence() {
  return (
    <Section
      id="evidence"
      title="How close does it get? A simulation study."
      className="border-t bg-surface/60"
      intro={
        <>
          {STUDY_N.toLocaleString('en-US')} virtual adult patients per scenario were simulated from the model, given levels with realistic
          assay error, and re-estimated by the app&rsquo;s own engine. Error is estimated vs true steady-state AUC24.
        </>
      }
    >
      <div
        role="region"
        aria-labelledby="evidence-caption"
        tabIndex={0}
        className="overflow-x-auto rounded-lg border bg-background focus-visible:outline-offset-0"
      >
        {/* transposed: metrics as rows keeps 4 columns, fits 320 px */}
        <table className="w-full border-collapse text-[13px] tabular-nums sm:text-sm" data-testid="evidence-table">
          <caption id="evidence-caption" className="border-b px-3 py-3 text-left text-[13px] font-medium text-muted-foreground sm:px-4">
            AUC24 error by levels used, N = {STUDY_N.toLocaleString('en-US')} virtual patients each
          </caption>
          <thead>
            <tr className="border-b text-[13px] text-muted-foreground">
              <th scope="col" className="w-[34%] px-3 py-2.5 text-left font-medium sm:px-4">
                Levels used
              </th>
              {EVIDENCE_ROWS.map((r) => (
                <th key={r.label} scope="col" className="px-3 py-2.5 text-right align-bottom font-medium text-foreground sm:px-4">
                  {r.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {METRICS.map(([label, fmt, strong]) => (
              <tr key={label} className="border-b last:border-0">
                <th scope="row" className="px-3 py-3 text-left font-normal text-muted-foreground sm:px-4">
                  {label}
                </th>
                {EVIDENCE_ROWS.map((r) => (
                  <td key={r.label} className={cn('px-3 py-3 text-right sm:px-4', strong && 'font-semibold')}>
                    {fmt(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="mt-6 grid gap-4 md:grid-cols-3">
        <li className="rounded-lg border bg-background p-4 text-sm leading-relaxed">
          <span className="font-medium">One level cuts typical error</span>{' '}
          <span className="text-muted-foreground">
            from about {Math.round(prior.rmse)}% to {Math.round(one.rmse)}% (RMSE). A second level adds little ({Math.round(two.rmse)}%) with
            this model&rsquo;s residual error.
          </span>
        </li>
        <li className="rounded-lg border bg-background p-4 text-sm leading-relaxed">
          <span className="font-medium">Timing errors matter more.</span>{' '}
          <span className="text-muted-foreground">
            Levels actually drawn 60 minutes later than recorded raise bias to {signed(STRESS.late.mpe)} and drop interval coverage to{' '}
            {STRESS.late.coverage.toFixed(1)}%.
          </span>
        </li>
        <li className="rounded-lg border bg-background p-4 text-sm leading-relaxed">
          <span className="font-medium">Dialysis status matters.</span>{' '}
          <span className="text-muted-foreground">
            Entering a hemodialysis patient as not on dialysis shifts bias to {signed(STRESS.hdAsNonHd.mpe)} in that subgroup.
          </span>
        </li>
      </ul>

      <div role="note" aria-labelledby="caveat-h" className="mt-6 flex gap-3 rounded-lg border border-info-border bg-info-soft p-4 sm:p-5">
        <Info className="mt-0.5 size-5 shrink-0 text-info" aria-hidden />
        <div className="text-sm leading-relaxed">
          <h3 id="caveat-h" className="font-semibold text-info">
            Read this before trusting the numbers
          </h3>
          <p className="mt-1 text-foreground">
            The same model generated and estimated the patients, so these figures describe how the estimator behaves when the model is
            exactly right. Real-world error will be larger. Model parameters were checked against secondary publications only, and some are
            marked UNVERIFIED. No clinical validation has been done.
          </p>
        </div>
      </div>

      <p className="mt-6 text-sm">
        <a href={REPORT_URL} className={textLink}>
          Full report with subgroups, stress tests and figures
        </a>
      </p>
    </Section>
  );
}

const LIMITS = [
  'Not a medical device; not cleared, approved or clinically validated. Do not use it to dose a real patient.',
  'One population model (adults, Goti 2018). Not for children, CRRT, peritoneal dialysis, ECMO, pregnancy, burns, cystic fibrosis or unstable renal function.',
  'Assumes renal function stays where the single creatinine says it is; steady-state AUC only.',
  'Intermittent infusions only; no continuous infusion.',
  'Wrong dose or draw times produce plausible-looking wrong answers, and the poor-fit warning does not catch all of them.',
  'Levels below the assay limit are not modelled.',
];

function Limitations() {
  return (
    <Section id="limitations" title="What it cannot do" className="border-t">
      <div className="rounded-lg border border-warn-border bg-warn-soft p-5 sm:p-6">
        <ul className="space-y-2.5 text-sm leading-relaxed">
          {LIMITS.map((l) => (
            <li key={l} className="flex gap-2.5">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
              <span>{l}</span>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

const STACK = [
  ['Engine', 'Python, numpy and scipy: two-compartment PK, MAP fit, sampling-importance-resampling'],
  ['Service', 'FastAPI with a strict OpenAPI contract and input range checks'],
  ['Front end', 'React, TypeScript and Tailwind; light and dark themes; works at phone width'],
  ['Tests', 'Unit, API and Playwright end-to-end tests with axe accessibility scans'],
  ['Traceability', 'Every requirement maps to a passing test; the build fails if one does not'],
  ['Packaging', 'Docker Compose with nginx in front of the API'],
];

function UnderTheHood() {
  return (
    <Section id="stack" title="Under the hood" className="border-t" intro="For engineers and reviewers.">
      <dl className="grid gap-x-10 gap-y-4 text-sm sm:grid-cols-2">
        {STACK.map(([k, v]) => (
          <div key={k} className="border-t pt-3">
            <dt className="font-medium">{k}</dt>
            <dd className="mt-1 leading-relaxed text-muted-foreground">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-6 text-sm">
        <a href={REPO} className={textLink}>
          Read the source
        </a>
      </p>
    </Section>
  );
}

const FAQ: { q: string; a: ReactNode }[] = [
  {
    q: 'Can I use this for a patient?',
    a: 'No. It is an educational demo: not a medical device, not clinically validated, and some model parameters are unverified. Use your institution’s validated software and protocols.',
  },
  {
    q: 'Why Bayesian instead of the two-level (Sawchuk-Zaske) equations?',
    a: 'The equations need two levels in the same dosing interval. A Bayesian estimate combines a population model with however many levels you have, one trough or none included, and reports how uncertain the result is. The 2020 vancomycin consensus guideline favours Bayesian software for AUC-guided dosing.',
  },
  {
    q: 'Which model does it use, and what is unverified?',
    a: 'Goti et al. 2018, a two-compartment model with creatinine clearance and dialysis as covariates. The original full text was not accessible, so parameters were cross-checked against publications that reproduce it. The CrCl weight basis, CrCl handling in hemodialysis, the creatinine floor boundary and the variability conversion could not be confirmed; the model-info drawer marks them UNVERIFIED.',
  },
  {
    q: 'How accurate is it?',
    a: (
      <>
        In simulation with the model assumed correct, typical AUC24 error (RMSE) is about {Math.round(two.rmse)}–{Math.round(one.rmse)}% with
        one or two levels and about {Math.round(prior.rmse)}% with none. Real-world accuracy is unknown and will be worse. See{' '}
        <a href="#evidence" className={textLink}>
          the simulation study
        </a>
        .
      </>
    ),
  },
  ...(STATIC_DEMO
    ? []
    : [
        {
          q: 'Do I need an account?',
          a: 'No. The calculator works without one and does not save what you enter. Accounts exist to demonstrate a secure sign-up and sign-in; they hold only your email, an optional display name and sign-in records.',
        },
      ]),
  {
    q: 'Where does my data go?',
    a: STATIC_DEMO
      ? 'Nowhere: this demo computes the estimate in your browser and saves nothing. Do not enter real patient information anywhere on this site.'
      : 'Calculator inputs are sent to the server to compute the estimate and are not saved. Do not enter real patient information anywhere on this site.',
  },
];

function Faq() {
  return (
    <Section id="faq" title="Questions" className="border-t">
      <div className="divide-y rounded-lg border bg-background">
        {FAQ.map(({ q, a }) => (
          <details key={q} className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-4 text-[15px] font-medium sm:px-5 [&::-webkit-details-marker]:hidden">
              {q}
              <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="px-4 pb-5 text-sm leading-relaxed text-muted-foreground sm:px-5">
              <p className="max-w-3xl">{a}</p>
            </div>
          </details>
        ))}
      </div>
    </Section>
  );
}

const SAMPLES = [
  ['stable', 'Stable renal function'],
  ['aki', 'Acute kidney injury'],
  ['hemodialysis', 'Hemodialysis'],
] as const;

function ClosingCta() {
  return (
    <section aria-labelledby="cta-h" className="border-t py-12 sm:py-16">
      <div className={wrap}>
        <div className="rounded-xl border bg-surface px-5 py-10 text-center sm:px-10">
          <ClipboardList className="mx-auto size-6 text-accent" aria-hidden />
          <h2 id="cta-h" className="mt-3 text-2xl font-semibold tracking-tight">
            Try it on a synthetic patient
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">Start empty, or open one of the three built-in cases.</p>
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <Link href="/app" className={primary}>
              Open the calculator
              <ArrowRight aria-hidden />
            </Link>
          </div>
          <ul className="mt-5 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm" aria-label="Synthetic cases">
            {SAMPLES.map(([id, label]) => (
              <li key={id}>
                <Link href={`/app?sample=${id}`} className={textLink}>
                  {label}
                </Link>
              </li>
            ))}
          </ul>
          {!STATIC_DEMO && (
            <p className="mt-8 text-sm text-muted-foreground">
              Questions or found a bug?{' '}
              <Link href="/contact" className={textLink}>
                Contact
              </Link>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

export default function Landing() {
  return (
    <>
      <Hero />
      <Audience />
      <HowItWorks />
      <Features />
      <Evidence />
      <Limitations />
      <UnderTheHood />
      <Faq />
      <ClosingCta />
    </>
  );
}
