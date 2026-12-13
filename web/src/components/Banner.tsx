import { TriangleAlert } from 'lucide-react';

export const DISCLAIMER = 'Educational demo. Not for clinical use.';

export function Banner() {
  return (
    <div role="note" aria-label="Disclaimer" className="border-b border-warn-border bg-warn-soft">
      <p className="mx-auto flex max-w-[1440px] items-center gap-2 px-4 py-1.5 sm:px-6 text-[13px] font-medium text-warn">
        <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
        {DISCLAIMER}
      </p>
    </div>
  );
}
