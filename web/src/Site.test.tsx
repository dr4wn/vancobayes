import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { navigate } from './lib/router';
import { fx, mockApi } from './test/fixtures';
import { mockFetch, renderAt } from './test/site';

afterEach(() => vi.unstubAllGlobals());

const main = () => screen.getByRole('main');

describe('Site', () => {
  it('[REQ-052][REQ-001] unknown route renders not-found page inside layout with banner', async () => {
    mockFetch();
    renderAt('/nope');
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    expect(document.title).toBe('Page not found · VancoBayes');
    expect(screen.getByRole('note', { name: 'Disclaimer' })).toHaveTextContent('Educational demo. Not for clinical use.');
    expect(main()).toHaveAttribute('id', 'main');
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  it('[REQ-052] each route sets a distinct title; navigation moves focus to main', async () => {
    mockFetch();
    renderAt('/contact');
    await screen.findByRole('heading', { level: 1, name: 'Contact' });
    const titles = new Set([document.title]);
    for (const p of ['/', '/app', '/missing']) {
      act(() => navigate(p));
      await waitFor(() => expect(main()).toHaveFocus());
      titles.add(document.title);
    }
    expect(titles.size).toBe(4);
  });

  it.each(['/login', '/signup', '/verify-email', '/forgot-password', '/reset-password', '/home', '/account'])(
    '[REQ-052] removed account route %s shows the not-found page',
    async (path) => {
      mockFetch();
      renderAt(path);
      expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
      expect(document.title).toBe('Page not found · VancoBayes');
      expect(window.location.pathname).toBe(path);
    },
  );

  it('[REQ-052] header links to the site pages and offers no sign-in', () => {
    mockFetch();
    renderAt('/');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/app', '/learn', '/#how', '/#evidence', '/contact']);
    expect(screen.queryByRole('link', { name: /sign in|create account/i })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();
  });

  it('[REQ-050] mobile menu button is an accessible disclosure for the nav', async () => {
    mockFetch();
    const user = userEvent.setup();
    renderAt('/');
    const btn = screen.getByRole('button', { name: 'Menu' });
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(btn).toHaveAttribute('aria-controls', 'site-nav');
    await user.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Contact' }));
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(window.location.pathname).toBe('/contact');
  });

  it('[REQ-052] /app renders the calculator with its toolbar', async () => {
    mockFetch();
    renderAt('/app');
    expect((await screen.findAllByRole('button', { name: /load sample patient/i }))[0]).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Model info' })).toBeInTheDocument();
    expect(document.title).toBe('Calculator · VancoBayes');
  });

  it('[REQ-052] /app?sample=<id> loads that sample, estimates once and strips the param', async () => {
    const calls = mockApi();
    renderAt('/app?sample=aki');
    await screen.findByTestId('metric-auc');
    expect(window.location.search).toBe('');
    const est = calls.filter((c) => c.url.endsWith('/api/estimate'));
    expect(est).toHaveLength(1);
    const aki = fx.samples.find((s) => s.id === 'aki')!.request;
    expect(est[0]!.body).toMatchObject({ patient: { age_years: aki.patient.age_years, scr_mg_dl: aki.patient.scr_mg_dl } });
  });

  it('[REQ-052] unknown sample id is ignored and removed', async () => {
    const calls = mockApi();
    renderAt('/app?sample=nope');
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/api/samples'))).toBe(true));
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(calls.some((c) => c.url.endsWith('/api/estimate'))).toBe(false);
  });

  it('/app?panel=model opens the model drawer', async () => {
    mockApi();
    renderAt('/app?panel=model');
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });
});
