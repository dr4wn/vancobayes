import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetch, renderAt, USER, type Call } from '@/test/site';

afterEach(() => vi.unstubAllGlobals());

const pw = (name = 'Password') => screen.getByLabelText(name, { selector: 'input' });
const posts = (calls: Call[], path: string) => calls.filter((c) => c.method === 'POST' && c.url === path);

describe('Login', () => {
  it('[REQ-061] success sets session user and honours safe next', async () => {
    let signedIn = false;
    const calls = mockFetch({
      'GET /api/auth/me': () => (signedIn ? { json: { user: USER } } : { status: 401, json: { detail: 'Not signed in' } }),
      'POST /api/auth/login': () => ((signedIn = true), { json: { user: USER } }),
    });
    const user = userEvent.setup();
    renderAt('/login?next=%2Faccount');
    await user.type(await screen.findByLabelText('Email'), 'ada@example.com');
    await user.type(pw(), 'copper lantern tidal orbit');
    expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'email');
    expect(pw()).toHaveAttribute('autocomplete', 'current-password');
    await user.dblClick(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { level: 1, name: 'Account settings' });
    expect(posts(calls, '/api/auth/login')).toHaveLength(1);
    expect(window.location.pathname).toBe('/account');
  });

  it('[REQ-055] wrong credentials show one generic alert, focused', async () => {
    mockFetch({ 'POST /api/auth/login': { status: 401, json: { detail: 'Incorrect email or password.' } } });
    const user = userEvent.setup();
    renderAt('/login');
    await user.type(await screen.findByLabelText('Email'), 'x@example.com');
    await user.type(pw(), 'whatever whatever');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Incorrect email or password.');
    expect(alert).toHaveFocus();
  });

  it('[REQ-056] unverified: offers resend; [REQ-058] 429 shows retry time', async () => {
    const calls = mockFetch({
      'POST /api/auth/login': (b) =>
        b?.password === 'slow down'
          ? { status: 429, json: { detail: 'Too many' }, headers: { 'Retry-After': '30' } }
          : { status: 403, json: { detail: 'Verify your email before signing in.', code: 'email_unverified' } },
      'POST /api/auth/resend-verification': { status: 202, json: { message: 'ok' } },
    });
    const user = userEvent.setup();
    renderAt('/login');
    await user.type(await screen.findByLabelText('Email'), 'ada@example.com');
    await user.type(pw(), 'right password here');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await user.click(await screen.findByRole('button', { name: 'Resend verification email' }));
    expect(await screen.findByText(/we sent a new link/)).toBeInTheDocument();
    expect(posts(calls, '/api/auth/resend-verification')[0]!.body).toEqual({ email: 'ada@example.com' });

    await user.clear(pw());
    await user.type(pw(), 'slow down');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Try again in 30 seconds.');
  });

  it('[REQ-034] empty submit shows linked field errors without calling the api', async () => {
    const calls = mockFetch();
    const user = userEvent.setup();
    renderAt('/login');
    await user.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await screen.findByTestId('error-summary')).toHaveFocus();
    const email = screen.getByLabelText('Email');
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(document.getElementById(email.getAttribute('aria-describedby')!)).toHaveTextContent('Enter your email address.');
    expect(posts(calls, '/api/auth/login')).toHaveLength(0);
  });
});

describe('Signup', () => {
  it('[REQ-054] guidance, live counter, show/hide, confirm check, then generic check-email screen', async () => {
    const calls = mockFetch({ 'POST /api/auth/signup': { status: 202, json: { message: 'whatever the server says' } } });
    const user = userEvent.setup();
    renderAt('/signup');
    expect(await screen.findByText(/Do not use this tool with patient information/)).toBeInTheDocument();
    const p = pw();
    expect(p).toHaveAttribute('autocomplete', 'new-password');
    expect(pw('Confirm password')).toHaveAttribute('autocomplete', 'new-password');
    expect(p.getAttribute('aria-describedby')).toContain('f-password-hint');
    await user.type(p, 'short one');
    expect(screen.getByText('9 / 15 characters minimum')).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    expect(p).toHaveAttribute('type', 'text');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');

    await user.type(screen.getByLabelText('Email'), 'new@example.com');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByTestId('error-summary')).toHaveTextContent('Password must be 15 to 256 characters.');
    expect(posts(calls, '/api/auth/signup')).toHaveLength(0);

    await user.type(p, ' plus more words');
    expect(screen.getByText('25 characters, minimum met')).toBeInTheDocument();
    await user.type(pw('Confirm password'), 'different');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByTestId('error-summary')).toHaveTextContent('Passwords do not match.');

    await user.clear(pw('Confirm password'));
    await user.type(pw('Confirm password'), 'short one plus more words');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('heading', { name: 'Check your email.' })).toHaveFocus();
    expect(screen.getByText(/If this address can be used for an account/)).toBeInTheDocument();
    expect(screen.queryByText('whatever the server says')).toBeNull();
    // display name omitted when blank
    expect(posts(calls, '/api/auth/signup')[0]!.body).toEqual({ email: 'new@example.com', password: 'short one plus more words' });
    expect(screen.getByRole('button', { name: /Resend email/ })).toBeDisabled();
  });

  it('[REQ-054] server 422 password policy maps to the password field', async () => {
    mockFetch({
      'POST /api/auth/signup': {
        status: 422,
        json: { detail: [{ loc: ['body', 'password'], msg: 'Your password cannot contain your email name.', type: 'password_policy' }] },
      },
    });
    const user = userEvent.setup();
    renderAt('/signup');
    await user.type(await screen.findByLabelText('Email'), 'ada@example.com');
    await user.type(screen.getByLabelText('Display name (optional)'), 'Ada');
    await user.type(pw(), 'ada ada ada ada ada');
    await user.type(pw('Confirm password'), 'ada ada ada ada ada');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await screen.findByTestId('error-summary');
    expect(pw()).toHaveAttribute('aria-invalid', 'true');
    expect(document.getElementById('f-password-err')).toHaveTextContent('Your password cannot contain your email name.');
    expect(screen.getByRole('link', { name: /Password:/ })).toHaveAttribute('href', '#f-password');
  });
});

describe('VerifyEmail', () => {
  it('[REQ-056] strips token at once, asks for sign-up password, posts token with password once per submit', async () => {
    const calls = mockFetch({ 'POST /api/auth/verify-email': { json: { message: 'ok' } } });
    const user = userEvent.setup();
    renderAt('/verify-email?token=secret-token');
    expect(window.location.search).toBe('');
    expect(await screen.findByText('Confirm your password to finish creating your account.')).toBeInTheDocument();
    const p = pw();
    expect(p).toHaveAttribute('autocomplete', 'current-password');
    expect(document.getElementById('f-password-hint')).toHaveTextContent("Use the password you chose when you signed up. If you didn't sign up, ignore this link.");
    expect(p.getAttribute('aria-describedby')).toContain('f-password-hint');
    // no request until the user submits, even under strict mode
    expect(posts(calls, '/api/auth/verify-email')).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Verify email' }));
    expect(await screen.findByTestId('error-summary')).toHaveTextContent('Enter your password.');
    expect(posts(calls, '/api/auth/verify-email')).toHaveLength(0);

    await user.type(p, 'copper lantern tidal orbit');
    await user.dblClick(screen.getByRole('button', { name: 'Verify email' }));
    expect(await screen.findByText('Email verified.')).toBeInTheDocument();
    expect(posts(calls, '/api/auth/verify-email')).toHaveLength(1);
    expect(posts(calls, '/api/auth/verify-email')[0]!.body).toEqual({ token: 'secret-token', password: 'copper lantern tidal orbit' });
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
  });

  it('400 keeps form usable with same token and offers a new link via resend-verification', async () => {
    const calls = mockFetch({
      'POST /api/auth/verify-email': (b) =>
        b?.password === 'the right one here' ? { json: { message: 'ok' } } : { status: 400, json: { detail: 'This link is invalid or has expired.' } },
      'POST /api/auth/resend-verification': { status: 202, json: { message: 'x' } },
    });
    const user = userEvent.setup();
    renderAt('/verify-email?token=tok');
    await user.type(await screen.findByLabelText('Password', { selector: 'input' }), 'not the right one');
    await user.click(screen.getByRole('button', { name: 'Verify email' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This link is invalid or has expired.');

    const fresh = screen.getByRole('region', { name: 'Request a new link' });
    await user.type(within(fresh).getByLabelText('Email'), 'ada@example.com');
    await user.click(within(fresh).getByRole('button', { name: 'Request a new link' }));
    expect(await within(fresh).findByText(/we sent a new link/)).toBeInTheDocument();
    expect(posts(calls, '/api/auth/resend-verification')[0]!.body).toEqual({ email: 'ada@example.com' });

    // retry with right password still uses the in-memory token
    await user.clear(pw());
    await user.type(pw(), 'the right one here');
    await user.click(screen.getByRole('button', { name: 'Verify email' }));
    expect(await screen.findByText('Email verified.')).toBeInTheDocument();
    expect(posts(calls, '/api/auth/verify-email').map((c) => c.body!.token)).toEqual(['tok', 'tok']);
  });

  it('[REQ-058] 429 shows retry time and keeps the form', async () => {
    mockFetch({ 'POST /api/auth/verify-email': { status: 429, json: { detail: 'Too many' }, headers: { 'Retry-After': '600' } } });
    const user = userEvent.setup();
    renderAt('/verify-email?token=tok');
    await user.type(await screen.findByLabelText('Password', { selector: 'input' }), 'some password here');
    await user.click(screen.getByRole('button', { name: 'Verify email' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Try again in 10 minutes.');
    expect(screen.getByRole('button', { name: 'Verify email' })).toBeEnabled();
  });

  it('missing token: no request, offers a new link', async () => {
    const calls = mockFetch();
    renderAt('/verify-email');
    expect(await screen.findByRole('alert')).toHaveTextContent('invalid or has expired');
    expect(screen.getByRole('button', { name: 'Request a new link' })).toBeInTheDocument();
    expect(posts(calls, '/api/auth/verify-email')).toHaveLength(0);
  });
});

describe('ForgotPassword', () => {
  it('[REQ-055] shows the same generic message after submit', async () => {
    const calls = mockFetch({ 'POST /api/auth/forgot-password': { status: 202, json: { message: 'x' } } });
    const user = userEvent.setup();
    renderAt('/forgot-password');
    await user.type(await screen.findByLabelText('Email'), 'anyone@example.com');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText(/If an account exists for that address, we sent a link/)).toBeInTheDocument();
    expect(posts(calls, '/api/auth/forgot-password')[0]!.body).toEqual({ email: 'anyone@example.com' });
  });
});

describe('ResetPassword', () => {
  it('[REQ-060] strips token, submits new password with it, shows success', async () => {
    const calls = mockFetch({ 'POST /api/auth/reset-password': { json: { message: 'ok' } } });
    const user = userEvent.setup();
    renderAt('/reset-password?token=reset-tok');
    expect(window.location.search).toBe('');
    const p = await screen.findByLabelText('New password', { selector: 'input' });
    expect(p).toHaveAttribute('autocomplete', 'new-password');
    await user.type(p, 'violet harbor gravel sonnet');
    await user.type(pw('Confirm new password'), 'violet harbor gravel sonnet');
    await user.click(screen.getByRole('button', { name: 'Set new password' }));
    expect(await screen.findByText(/You have been signed out everywhere/)).toBeInTheDocument();
    expect(posts(calls, '/api/auth/reset-password')[0]!.body).toEqual({ token: 'reset-tok', password: 'violet harbor gravel sonnet' });
  });

  it('400 shows invalid-link message with link to request a new one', async () => {
    mockFetch({ 'POST /api/auth/reset-password': { status: 400, json: { detail: 'This link is invalid or has expired.' } } });
    const user = userEvent.setup();
    renderAt('/reset-password?token=old');
    await user.type(await screen.findByLabelText('New password', { selector: 'input' }), 'violet harbor gravel sonnet');
    await user.type(pw('Confirm new password'), 'violet harbor gravel sonnet');
    await user.click(screen.getByRole('button', { name: 'Set new password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This reset link is invalid or has expired.');
    expect(screen.getByRole('link', { name: 'Request a new reset link' })).toHaveAttribute('href', '/forgot-password');
  });

  it('without token shows invalid link and never posts', async () => {
    const calls = mockFetch();
    renderAt('/reset-password');
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(posts(calls, '/api/auth/reset-password')).toHaveLength(0);
  });
});
