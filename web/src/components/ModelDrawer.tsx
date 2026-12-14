import { BookOpen, ExternalLink, Loader2, TriangleAlert } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { api, type ModelInfo as ContractModelInfo } from '@/api/client';

// verification_caveat is served as an extra field beyond the contract
type ModelInfo = ContractModelInfo & { verification_caveat?: string | null };
import { Banner } from './Banner';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Sheet } from './ui/sheet';
import { cn, fmt } from '@/lib/utils';

const Unverified = () => <Badge tone="warn">UNVERIFIED</Badge>;
const Verified = ({ ok }: { ok: boolean }) => (ok ? <span className="text-xs text-muted-foreground">verified</span> : <Unverified />);

const humanize = (k: string) => k.replace(/_/g, ' ');
const show = (v: unknown) => (v == null ? '–' : typeof v === 'object' ? JSON.stringify(v) : String(v));

function H({ children }: { children: ReactNode }) {
  return <h3 className="mb-2 mt-7 text-[13px] font-semibold first:mt-0">{children}</h3>;
}

function KV({ obj }: { obj: Record<string, unknown> }) {
  return (
    <dl className="grid grid-cols-[minmax(140px,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[13px]">
      {Object.entries(obj).map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{humanize(k)}</dt>
          <dd className="font-mono text-[12px] tabular-nums wrap-anywhere">{show(v)}</dd>
        </div>
      ))}
    </dl>
  );
}

const th = 'whitespace-nowrap py-2 pr-3 text-left text-xs font-medium text-muted-foreground';
const td = 'py-2 pr-3 align-top';

export function ModelDrawer({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const [model, setModel] = useState<ModelInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || model) return;
    api.model().then(setModel, (e: Error) => setError(e.message));
  }, [open, model]);

  return (
    <Sheet
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button size="sm">
          <BookOpen aria-hidden /> Model info
        </Button>
      }
      title="Population model"
      description={model?.name ?? 'Model metadata and parameter provenance'}
    >
      <div className="-mx-6 -mt-5 mb-5">
        <Banner />
      </div>
      {!model && !error && (
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Loading model
        </p>
      )}
      {error && <p className="text-[13px] text-danger">Could not load model: {error}</p>}
      {model && (
        <div className="pb-6">
          {model.verification_caveat && (
            <div
              role="note"
              className="mb-3 flex gap-2.5 rounded-md border border-warn-border bg-warn-soft px-3.5 py-3 text-[13px]"
              data-testid="verification-caveat"
            >
              <TriangleAlert className="mt-px size-4 shrink-0 text-warn" aria-hidden />
              <div>
                <p className="font-semibold text-warn">Verification caveat</p>
                <p className="mt-1 leading-relaxed text-foreground">{model.verification_caveat}</p>
              </div>
            </div>
          )}
          {model.unverified.length > 0 && (
            <div
              role="note"
              className="mb-6 flex gap-2.5 rounded-md border border-warn-border bg-warn-soft px-3.5 py-3 text-[13px]"
              data-testid="unverified-callout"
            >
              <TriangleAlert className="mt-px size-4 shrink-0 text-warn" aria-hidden />
              <div className="min-w-0 wrap-anywhere">
                <p className="font-semibold text-warn">
                  {model.unverified.length} value{model.unverified.length === 1 ? '' : 's'} not verified against the source
                </p>
                <p className="mt-1 text-foreground">
                  {model.unverified.map((k, i) => (
                    <span key={k}>
                      {i > 0 && ', '}
                      <code className="font-mono text-[12px]">{k}</code>
                    </span>
                  ))}
                </p>
              </div>
            </div>
          )}

          <H>Citation</H>
          <p className="text-[13px] leading-relaxed">{model.citation}</p>
          <p className="mt-2 flex flex-wrap gap-x-4 text-[13px]">
            {model.doi && (
              <a
                href={`https://doi.org/${model.doi}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-accent underline-offset-2 hover:underline"
              >
                doi:{model.doi} <ExternalLink className="size-3" aria-hidden />
                <span className="sr-only">(opens in new tab)</span>
              </a>
            )}
            {model.pmid && <span className="text-muted-foreground">PMID {model.pmid}</span>}
          </p>

          <H>Structure</H>
          <p className="text-[13px]">{model.structure}</p>

          <H>Covariate model</H>
          <KV obj={model.covariate_model} />

          <H>Parameters</H>
          {/* focusable so keyboard users can scroll on phones */}
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Parameters table">
            <table className="w-full text-[13px] tabular-nums">
              <thead>
                <tr className="border-b">
                  <th scope="col" className={th}>
                    Key
                  </th>
                  <th scope="col" className={cn(th, 'text-right')}>
                    Value
                  </th>
                  <th scope="col" className={th}>
                    Unit
                  </th>
                  <th scope="col" className={th}>
                    Source
                  </th>
                  <th scope="col" className={th}>
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {model.parameters.map((p) => (
                  <tr key={p.key} className={cn('border-b last:border-b-0', !p.verified && 'bg-warn-soft')} data-verified={p.verified}>
                    <td className={td}>
                      <code className="font-mono text-[12px]">{p.key}</code>
                      <div className="text-xs text-muted-foreground">{p.description}</div>
                    </td>
                    <td className={cn(td, 'text-right font-medium')}>{p.value ?? '–'}</td>
                    <td className={cn(td, 'text-muted-foreground')}>{p.unit || '–'}</td>
                    <td className={cn(td, 'text-xs text-muted-foreground')}>{p.source}</td>
                    <td className={td}>
                      <Verified ok={p.verified} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <H>Inter-individual variability</H>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Inter-individual variability table">
            <table className="w-full text-[13px] tabular-nums">
              <thead>
                <tr className="border-b">
                  <th scope="col" className={th}>
                    Parameter
                  </th>
                  <th scope="col" className={cn(th, 'text-right')}>
                    CV (%)
                  </th>
                  <th scope="col" className={cn(th, 'text-right')}>
                    ω² (log)
                  </th>
                  <th scope="col" className={th}>
                    Source
                  </th>
                  <th scope="col" className={th}>
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {model.iiv.map((r) => (
                  <tr key={r.parameter} className={cn('border-b last:border-b-0', !r.verified && 'bg-warn-soft')}>
                    <td className={cn(td, 'font-medium')}>{r.parameter}</td>
                    <td className={cn(td, 'text-right')}>{fmt(r.cv_percent)}</td>
                    <td className={cn(td, 'text-right')}>{fmt(r.omega2_log, 3)}</td>
                    <td className={cn(td, 'text-xs text-muted-foreground')}>{r.source}</td>
                    <td className={td}>
                      <Verified ok={r.verified} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <H>Residual error</H>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-[13px] tabular-nums">
            <span>
              <span className="text-muted-foreground">Proportional</span>{' '}
              {model.residual.proportional_cv == null ? '–' : `${fmt(model.residual.proportional_cv * 100)}% CV`}
            </span>
            <span>
              <span className="text-muted-foreground">Additive</span> {fmt(model.residual.additive_sd_mg_l, 2)} mg/L SD
            </span>
            <Verified ok={model.residual.verified} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{model.residual.source}</p>

          <H>Studied population</H>
          <KV obj={model.studied_population} />

          <H>Targets</H>
          <KV obj={model.targets} />
        </div>
      )}
    </Sheet>
  );
}
