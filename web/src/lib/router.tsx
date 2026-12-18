import { useEffect, useSyncExternalStore, type AnchorHTMLAttributes } from 'react';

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

// strip one-time token from address bar and history before anything else can read or leak it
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

export function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to, { replace: true }), [to]);
  return null;
}

// only same-origin relative paths: "/x" yes; "//x", "/\x", schemes, control chars and their encoded forms no
export function safeNext(raw: string | null | undefined, fallback = '/home'): string {
  if (!raw) return fallback;
  const bad = (v: string) =>
    !v.startsWith('/') || v.startsWith('//') || v.includes('\\') || /\s/.test(v) || [...v].some((c) => c < ' ' || c === '\x7f');
  // decode until stable so "%2F%2F", "%5C" and double-encoded forms are checked too
  for (let v = raw, i = 0; ; i++) {
    if (bad(v)) return fallback;
    let next: string;
    try {
      next = decodeURIComponent(v);
    } catch {
      return fallback;
    }
    if (next === v) break;
    if (i === 3) return fallback;
    v = next;
  }
  try {
    const u = new URL(raw, window.location.origin);
    if (u.origin !== window.location.origin) return fallback;
  } catch {
    return fallback;
  }
  return raw;
}
