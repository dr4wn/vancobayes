import { useSyncExternalStore, type AnchorHTMLAttributes } from 'react';

// ponytail: history-api router, flat path table only; add a router lib when nested or param routes appear

// vite base ('/' by default, '/<repo>/' for the github pages demo); app paths below are base-relative
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
const unbase = (p: string) => (BASE && (p === BASE || p.startsWith(`${BASE}/`)) ? p.slice(BASE.length) || '/' : p);

// seq counts history entries visited, so a push to the same url still re-renders and remounts keyed children
let seq = 0;
const listeners = new Set<() => void>();
const emit = (bump: boolean) => {
  if (bump) seq++;
  listeners.forEach((l) => l());
};
window.addEventListener('popstate', () => emit(true));

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}

const snapshot = () => `${seq} ${unbase(window.location.pathname)}${window.location.search}${window.location.hash}`;

export function navigate(to: string, { replace = false, state = null as unknown } = {}) {
  window.history[replace ? 'replaceState' : 'pushState'](state, '', BASE + to);
  emit(!replace);
}

export function useLocation() {
  const snap = useSyncExternalStore(subscribe, snapshot);
  const sp = snap.indexOf(' ');
  const url = new URL(snap.slice(sp + 1), window.location.origin);
  return { key: snap.slice(0, sp), pathname: url.pathname, search: url.search, hash: url.hash, params: url.searchParams };
}

// read a one-shot query param and strip it from the address bar and history
export function takeQueryParam(name: string) {
  const url = new URL(window.location.href);
  const value = url.searchParams.get(name);
  if (value != null) {
    url.searchParams.delete(name);
    navigate(unbase(url.pathname) + url.search + url.hash, { replace: true, state: window.history.state });
  }
  return value;
}

const isInternal = (href: string) => href.startsWith('/') && !href.startsWith('//') && !href.startsWith('/api/');

export function Link({ href, onClick, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      href={isInternal(href) ? BASE + href : href}
      {...props}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || props.target || props.download != null) return;
        if (!isInternal(href)) return;
        e.preventDefault();
        navigate(href);
      }}
    />
  );
}
