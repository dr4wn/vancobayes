import { Menu, Moon, Sun, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { STATIC_DEMO } from '@/api/client';
import { useTheme } from '@/hooks/useTheme';
import { Link, useLocation } from '@/lib/router';
import { cn } from '@/lib/utils';
import { Banner } from './Banner';
import { Button } from './ui/button';

const NAV = [
  { href: '/app', label: 'Calculator' },
  { href: '/learn', label: 'Teaching mode' },
  { href: '/#how', label: 'How it works' },
  { href: '/#evidence', label: 'Validation' },
  ...(STATIC_DEMO ? [] : [{ href: '/contact', label: 'Contact' }]),
];

const navLink =
  'block rounded-md px-2.5 py-2 text-sm text-foreground hover:bg-surface min-[900px]:py-1.5 aria-[current=page]:font-medium aria-[current=page]:underline aria-[current=page]:decoration-accent aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-[6px]';

export function Header() {
  const { theme, toggle } = useTheme();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const current = (href: string) => (pathname === href ? ('page' as const) : undefined);

  return (
    <header className="sticky top-0 z-30 bg-background/95 backdrop-blur">
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Skip to main content
      </a>
      <div className="border-b">
        <div className="mx-auto flex min-h-14 max-w-[1440px] flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 sm:px-6">
          <Link href="/" className="flex items-center gap-2 rounded-md text-[15px] font-semibold tracking-tight" aria-current={current('/')}>
            <svg viewBox="0 0 16 16" className="size-4 text-accent" aria-hidden>
              <path d="M1 12 C4 12 4.5 3 7 3 S10 10 15 11" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            VancoBayes
          </Link>

          <div className="ml-auto flex items-center gap-1 min-[900px]:order-3 min-[900px]:ml-0">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggle}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title="Toggle theme"
            >
              {theme === 'dark' ? <Sun /> : <Moon />}
            </Button>
            <Button
              ref={menuBtn}
              variant="outline"
              size="sm"
              className="min-[900px]:hidden"
              aria-expanded={open}
              aria-controls="site-nav"
              onClick={() => setOpen((o) => !o)}
            >
              {open ? <X aria-hidden /> : <Menu aria-hidden />} Menu
            </Button>
          </div>

          <nav
            id="site-nav"
            aria-label="Main"
            className={cn('order-3 w-full min-[900px]:order-2 min-[900px]:flex min-[900px]:w-auto min-[900px]:flex-1', open ? 'block' : 'hidden')}
            onClick={(e) => {
              if ((e.target as Element).closest('a')) setOpen(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && open) {
                setOpen(false);
                menuBtn.current?.focus();
              }
            }}
          >
            <ul className="flex flex-col gap-0.5 border-t py-2 min-[900px]:flex-row min-[900px]:items-center min-[900px]:border-0 min-[900px]:py-0">
              {NAV.map((n) => (
                <li key={n.href}>
                  <Link href={n.href} className={navLink} aria-current={current(n.href)}>
                    {n.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </div>
      <Banner />
    </header>
  );
}
