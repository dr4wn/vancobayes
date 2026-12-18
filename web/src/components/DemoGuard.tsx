import * as Dialog from '@radix-ui/react-dialog';
import { TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { DISCLAIMER } from './Banner';
import { Button } from './ui/button';

const ACK_KEY = 'vb-demo-ack';

// static demo only: blocks the page on first load of each browser session until acknowledged
export function DemoGuard() {
  const [open, setOpen] = useState(() => sessionStorage.getItem(ACK_KEY) !== '1');
  const acknowledge = () => {
    sessionStorage.setItem(ACK_KEY, '1');
    setOpen(false);
  };
  const block = (e: Event) => e.preventDefault();
  return (
    <Dialog.Root open={open}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <Dialog.Content
          onEscapeKeyDown={block}
          onInteractOutside={block}
          className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl border border-warn-border bg-background p-6 shadow-xl focus:outline-none"
        >
          <Dialog.Title className="flex items-center gap-2 text-lg font-semibold text-warn">
            <TriangleAlert className="size-5 shrink-0" aria-hidden />
            {DISCLAIMER}
          </Dialog.Title>
          <Dialog.Description asChild>
            <div className="mt-3 space-y-2 text-sm leading-relaxed text-muted-foreground">
              <p className="font-medium text-foreground">
                Not a medical device; not cleared, approved or clinically validated. Do not use it to dose a real patient.
              </p>
              <p>
                This public demo runs the dosing engine in your browser. Nothing you enter leaves your device; the first estimate
                downloads about 25 MB of Python runtime and libraries (Pyodide, NumPy, SciPy) from the jsDelivr CDN.
              </p>
            </div>
          </Dialog.Description>
          <Button variant="primary" className="mt-5 w-full justify-center" onClick={acknowledge}>
            I understand: educational use only
          </Button>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
