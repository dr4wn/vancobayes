import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { navigate } from './lib/router';
import { fx, mockApi } from './test/fixtures';
import { mockFetch, renderAt, signedIn } from './test/site';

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
    renderAt('/login');
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    const titles = new Set([document.title]);
    for (const p of ['/signup', '/forgot-password', '/reset-password', '/verify-email', '/contact', '/', '/missing']) {
      act(() => navigate(p));
      await waitFor(() => expect(main()).toHaveFocus());
      titles.add(document.title);
    }
    expect(titles.size).toBe(8);
  });

  it('[REQ-061] protected route redirects anonymous user to /login with next', async () => {
    mockFetch();
    renderAt('/account?tab=x');
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    expect(window.location.pathname + window.location.search).toBe(`/login?next=${encodeURIComponent('/account?tab=x')}`);
  });

  it('[REQ-061] signed-in user on /login goes to safe next, on /signup to /home', async () => {
    mockFetch(signedIn());
    renderAt('/login?next=%2F%2Fevil.example');
    await screen.findByRole('heading', { level: 1, name: 'Welcome, Ada' });
    expect(window.location.pathname).toBe('/home');
    act(() => navigate('/login?next=%2Faccount'));
    await screen.findByRole('heading', { level: 1, name: 'Account settings' });
    act(() => navigate('/signup'));
    await screen.findByRole('heading', { level: 1, name: 'Welcome, Ada' });
  });

  it('[REQ-052] header shows sign in links when signed out and Home + account menu when signed in', async () => {
    mockFetch();
    const { unmount } = renderAt('/');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(await within(nav).findByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(within(nav).getByRole('link', { name: 'Create account' })).toHaveAttribute('href', '/signup');
    expect(within(nav).getByRole('link', { name: 'Calculator' })).toHaveAttribute('href', '/app');
    unmount();

    const calls = mockFetch({ ...signedIn(), 'POST /api/auth/logout': { status: 204 } });
    const user = userEvent.setup();
    renderAt('/');
    const nav2 = screen.getByRole('navigation', { name: 'Main' });
    expect(await within(nav2).findByRole('link', { name: 'Home' })).toHaveAttribute('href', '/home');
    expect(within(nav2).queryByRole('link', { name: 'Sign in' })).toBeNull();
    await user.click(within(nav2).getByRole('button', { name: 'Account' }));
    expect(await screen.findByRole('menuitem', { name: 'Account settings' })).toHaveAttribute('href', '/account');
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(await screen.findByText('You have signed out.')).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/auth/logout' && c.method === 'POST')).toBe(true);
    expect(await within(nav2).findByRole('link', { name: 'Sign in' })).toBeInTheDocument();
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
