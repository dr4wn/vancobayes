import { useEffect, useRef, type ComponentType } from 'react';
import App from './App';
import { STATIC_DEMO } from './api/client';
import { DemoGuard } from './components/DemoGuard';
import { Header } from './components/Header';
import { Link, useLocation } from './lib/router';
import { REPO } from './lib/utils';
import Contact from './pages/Contact';
import Landing from './pages/Landing';
import Learn from './pages/Learn';
import NotFound from './pages/NotFound';

type Route = { title: string; page: ComponentType };

const ROUTES: Record<string, Route> = {
  '/': { title: 'VancoBayes: Bayesian vancomycin dosing, educational demo', page: Landing },
  '/app': { title: 'Calculator · VancoBayes', page: App },
  '/learn': { title: 'Teaching mode · VancoBayes', page: Learn },
  // static demo has no server: no contact form
  ...(!STATIC_DEMO && { '/contact': { title: 'Contact · VancoBayes', page: Contact } }),
};
const NOT_FOUND: Route = { title: 'Page not found · VancoBayes', page: NotFound };

const routeFor = (pathname: string) => ROUTES[pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname] ?? NOT_FOUND;

const footLink = 'hover:text-foreground hover:underline underline-offset-2';

function Footer() {
  const doc = (path: string) => `${REPO}/blob/main/${path}`;
  return (
    <footer className="border-t bg-background text-[13px] text-muted-foreground">
      <div className="mx-auto grid max-w-[1440px] gap-6 px-4 py-8 sm:grid-cols-3 sm:px-6">
        <nav aria-labelledby="foot-product">
          <h2 id="foot-product" className="mb-2 font-medium text-foreground">
            Product
          </h2>
          <ul className="space-y-1.5">
            <li><Link className={footLink} href="/app">Calculator</Link></li>
            <li><Link className={footLink} href="/#how">How it works</Link></li>
            <li><Link className={footLink} href="/#evidence">Validation</Link></li>
            {!STATIC_DEMO && <li><Link className={footLink} href="/contact">Contact</Link></li>}
          </ul>
        </nav>
        <nav aria-labelledby="foot-docs">
          <h2 id="foot-docs" className="mb-2 font-medium text-foreground">
            Documentation
          </h2>
          <ul className="space-y-1.5">
            <li><a className={footLink} href={doc('validation/report.md')}>Validation report</a></li>
            <li><a className={footLink} href={doc('docs/pk_model_spec.md')}>Model specification</a></li>
            <li><a className={footLink} href={`${REPO}/tree/main/docs/dhf`}>Design history file</a></li>
            <li><a className={footLink} href={doc('docs/ROADMAP.md')}>Roadmap</a></li>
          </ul>
        </nav>
        <div>
          <h2 className="mb-2 font-medium text-foreground">Project</h2>
          <p className="mb-1.5"><a className={footLink} href={REPO}>Source code</a></p>
          <p className="leading-relaxed">Educational demo, not for clinical use. Not a medical device; not cleared or approved by any regulator.</p>
        </div>
      </div>
    </footer>
  );
}

function Layout() {
  const { key, pathname, hash } = useLocation();
  const route = routeFor(pathname);
  const main = useRef<HTMLElement>(null);
  const at = `${key} ${pathname}${hash}`;
  const shown = useRef(at);

  useEffect(() => {
    document.title = route.title;
  }, [route.title]);

  // on in-app navigation: scroll to hash target or top, focus main so screen readers start at new content
  useEffect(() => {
    // compare with last location, not a first-run flag: strict mode re-runs effects on mount
    if (shown.current === at) return;
    shown.current = at;
    const target = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [at, hash]);

  // first load with hash: target did not exist when browser tried to scroll
  useEffect(() => {
    if (window.location.hash) document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView();
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-surface">
      {STATIC_DEMO && <DemoGuard />}
      <Header />
      <main id="main" ref={main} tabIndex={-1} className="flex-1 focus:outline-none">
        <route.page />
      </main>
      <Footer />
    </div>
  );
}

export default function Site() {
  return <Layout />;
}
