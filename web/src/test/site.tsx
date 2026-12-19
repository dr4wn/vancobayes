import { render } from '@testing-library/react';
import { StrictMode } from 'react';
import { vi } from 'vitest';
import Site from '@/Site';

type Reply = { status?: number; json?: unknown; headers?: Record<string, string> };
type Route = Reply | ((body: Record<string, unknown> | undefined) => Reply);
export type Call = { url: string; method: string; body: Record<string, unknown> | undefined; init: RequestInit };

// keys like "POST /api/contact"; unmatched: 404
export function mockFetch(routes: Record<string, Route> = {}) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      calls.push({ url, method, body, init });
      const r = routes[`${method} ${url}`];
      const reply = (typeof r === 'function' ? r(body) : r) ?? { status: 404, json: { detail: 'Not Found' } };
      const status = reply.status ?? 200;
      return new Response(status === 204 ? null : JSON.stringify(reply.json ?? {}), {
        status,
        headers: { 'Content-Type': 'application/json', ...reply.headers },
      });
    }),
  );
  return calls;
}

export function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  return render(
    <StrictMode>
      <Site />
    </StrictMode>,
  );
}
