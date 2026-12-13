import { Moon, Sun } from 'lucide-react';
import type { SamplePatient } from '@/api/client';
import type { Theme } from '@/hooks/useTheme';
import { Banner } from './Banner';
import { ModelDrawer } from './ModelDrawer';
import { SampleMenu } from './SampleMenu';
import { Button } from './ui/button';

type Props = {
  theme: Theme;
  onToggleTheme: () => void;
  samples: SamplePatient[] | null;
  onSample: (s: SamplePatient) => void;
};

export function Header({ theme, onToggleTheme, samples, onSample }: Props) {
  return (
    <header className="sticky top-0 z-30 bg-background/95 backdrop-blur">
      <div className="border-b">
        <div className="mx-auto flex min-h-14 max-w-[1440px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
          <div className="flex items-baseline gap-3">
            <span className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
              <svg viewBox="0 0 16 16" className="size-4 text-accent" aria-hidden>
                <path d="M1 12 C4 12 4.5 3 7 3 S10 10 15 11" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
              VancoBayes
            </span>
            <span className="hidden text-[13px] text-muted-foreground md:inline">Bayesian vancomycin AUC dosing</span>
          </div>
          <nav aria-label="Toolbar" className="flex flex-wrap items-center gap-2">
            <SampleMenu samples={samples} onSelect={onSample} />
            <ModelDrawer />
            <Button
              variant="ghost"
              size="icon"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title="Toggle theme"
            >
              {theme === 'dark' ? <Sun /> : <Moon />}
            </Button>
          </nav>
        </div>
      </div>
      <Banner />
    </header>
  );
}
