import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetch, renderAt, signedIn, USER } from '@/test/site';

afterEach(() => vi.unstubAllGlobals());

const input = (name: string) => screen.getByLabelText(name, { selector: 'input' });

describe('Home', () => {
  it('[REQ-061] greets user and shows account status, sessions and quick links', async () => {
    mockFetch(signedIn());
    renderAt('/home');
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome, Ada' })).toBeInTheDocument();
    expect(screen.getByText(USER.email)).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByTestId('active-sessions')).toHaveTextContent('2');
    expect(screen.getByRole('link', { name: 'Sign out other sessions' })).toHaveAttribute('href', '/account#sessions');
    expect(screen.getByRole('link', { name: 'Open the calculator' })).toHaveAttribute('href', '/app');
    expect(screen.getByRole('link', { name: 'Acute kidney injury' })).toHaveAttribute('href', '/app?sample=aki');
    expect(screen.getByRole('link', { name: 'Model assumptions' })).toHaveAttribute('href', '/app?panel=model');
    expect(within(screen.getByRole('main')).getByRole('link', { name: /Validation report/ }).getAttribute('href')).toMatch(/#validation-headline$/);
    expect(screen.getByRole('link', { name: /Model citation/ })).toHaveAttribute('href', 'https://doi.org/10.1097/FTD.0000000000000490');
    expect(screen.getByRole('heading', { name: 'Security tips' })).toBeInTheDocument();
  });

  it('falls back to email when display name is empty', async () => {
    mockFetch(signedIn({ ...USER, display_name: '', active_sessions: 1 }));
    renderAt('/home');
    expect(await screen.findByRole('heading', { level: 1, name: `Welcome, ${USER.email}` })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Sign out other sessions' })).toBeNull();
  });
});

describe('Account', () => {
  it('[REQ-062] change password: current required, 401 message, success clears fields', async () => {
    const calls = mockFetch({
      ...signedIn(),
      'POST /api/auth/change-password': (b) =>
        b?.current_password === 'right current pw'
          ? { json: { message: 'ok' } }
          : { status: 401, json: { detail: 'Current password is incorrect.' } },
    });
    const user = userEvent.setup();
    renderAt('/account');
    await screen.findByRole('heading', { level: 1, name: 'Account settings' });
    expect(input('Current password')).toHaveAttribute('autocomplete', 'current-password');
    expect(input('New password')).toHaveAttribute('autocomplete', 'new-password');
    await user.type(input('Current password'), 'wrong current pw');
    await user.type(input('New password'), 'violet harbor gravel sonnet');
    await user.type(input('Confirm new password'), 'violet harbor gravel sonnet');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Current password is incorrect.');
    await user.clear(input('Current password'));
    await user.type(input('Current password'), 'right current pw');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('Password changed. Other sessions were signed out.')).toBeInTheDocument();
    expect(input('New password')).toHaveValue('');
    expect(calls.filter((c) => c.url === '/api/auth/change-password').at(-1)!.body).toEqual({
      current_password: 'right current pw',
      new_password: 'violet harbor gravel sonnet',
    });
  });

  it('[REQ-062] sign out other sessions reports revoked count', async () => {
    mockFetch({ ...signedIn(), 'POST /api/auth/logout-others': { json: { revoked: 1 } } });
    const user = userEvent.setup();
    renderAt('/account');
    const sessions = await screen.findByRole('region', { name: 'Sessions' });
    expect(within(sessions).getByText('You are signed in on 2 devices.')).toBeInTheDocument();
    await user.click(within(sessions).getByRole('button', { name: 'Sign out other sessions' }));
    expect(await within(sessions).findByText('Signed out of 1 other session.')).toBeInTheDocument();
  });

  it('[REQ-062] delete account needs password and confirmation, then signs out with notice', async () => {
    let deleted = false;
    const calls = mockFetch({
      'GET /api/auth/me': () => (deleted ? { status: 401, json: {} } : { json: { user: USER } }),
      'POST /api/auth/delete-account': (b) =>
        b?.password === 'my password here' ? ((deleted = true), { status: 204 }) : { status: 401, json: { detail: 'Password is incorrect.' } },
    });
    const user = userEvent.setup();
    renderAt('/account');
    const del = await screen.findByRole('region', { name: 'Delete account' });
    await user.click(within(del).getByRole('button', { name: 'Delete account' }));
    expect(await within(del).findByTestId('error-summary')).toHaveTextContent('Confirm that you understand');
    expect(calls.some((c) => c.url === '/api/auth/delete-account')).toBe(false);

    await user.type(within(del).getByLabelText('Password', { selector: 'input' }), 'wrong one');
    await user.click(within(del).getByLabelText('I understand this cannot be undone'));
    await user.click(within(del).getByRole('button', { name: 'Delete account' }));
    expect(await within(del).findByRole('alert')).toHaveTextContent('Password is incorrect.');

    await user.clear(within(del).getByLabelText('Password', { selector: 'input' }));
    await user.type(within(del).getByLabelText('Password', { selector: 'input' }), 'my password here');
    await user.click(within(del).getByRole('button', { name: 'Delete account' }));
    expect(await screen.findByText('Your account was deleted.')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
    expect(window.history.state).toBeNull();
  });
});
