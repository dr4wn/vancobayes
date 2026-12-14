import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetch } from '@/test/site';
import { AuthError, auth, retryAfterSeconds, waitText } from './auth';
import { ApiValidationError } from './client';

afterEach(() => vi.unstubAllGlobals());

describe('auth client', () => {
  it('[REQ-059] every POST sends X-Requested-With and same-origin credentials; GET sends no custom header', async () => {
    const calls = mockFetch({
      'POST /api/auth/login': { json: { user: {} } },
      'POST /api/auth/logout': { status: 204 },
      'GET /api/auth/me': { json: { user: {} } },
    });
    await auth.login('a@example.com', 'pw');
    await auth.logout();
    await auth.me();
    const [login, logout, me] = calls;
    expect(login!.init.credentials).toBe('same-origin');
    expect(login!.init.headers).toEqual({ 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' });
    expect(login!.body).toEqual({ email: 'a@example.com', password: 'pw' });
    expect(logout!.init.headers).toEqual({ 'X-Requested-With': 'fetch' });
    expect(logout!.init.body).toBeUndefined();
    expect(me!.init.credentials).toBe('same-origin');
    expect(me!.init.headers).toBeUndefined();
  });

  it('maps every endpoint to the contract path and body', async () => {
    const calls = mockFetch(
      Object.fromEntries(
        ['signup', 'resend-verification', 'verify-email', 'forgot-password', 'reset-password', 'change-password', 'logout-others', 'delete-account'].map((p) => [
          `POST /api/auth/${p}`,
          { json: {} },
        ]),
      ),
    );
    await auth.signup({ email: 'e', password: 'p' });
    await auth.resendVerification('e');
    await auth.verifyEmail('t', 'p');
    await auth.forgotPassword('e');
    await auth.resetPassword('t', 'p');
    await auth.changePassword('a', 'b');
    await auth.logoutOthers();
    await auth.deleteAccount('p');
    expect(calls.map((c) => [c.url, c.body])).toEqual([
      ['/api/auth/signup', { email: 'e', password: 'p' }],
      ['/api/auth/resend-verification', { email: 'e' }],
      ['/api/auth/verify-email', { token: 't', password: 'p' }],
      ['/api/auth/forgot-password', { email: 'e' }],
      ['/api/auth/reset-password', { token: 't', password: 'p' }],
      ['/api/auth/change-password', { current_password: 'a', new_password: 'b' }],
      ['/api/auth/logout-others', undefined],
      ['/api/auth/delete-account', { password: 'p' }],
    ]);
  });

  it('[REQ-054] 422 detail list becomes ApiValidationError with field locs', async () => {
    const detail = [{ loc: ['body', 'password'], msg: 'This password is too common. Choose a different one.', type: 'password_policy' }];
    mockFetch({ 'POST /api/auth/signup': { status: 422, json: { detail } } });
    const e = await auth.signup({ email: 'e', password: 'p' }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApiValidationError);
    expect((e as ApiValidationError).detail).toEqual(detail);
  });

  it('[REQ-055] 401 keeps server message; 403 carries email_unverified code', async () => {
    mockFetch({
      'POST /api/auth/login': (b) =>
        b?.password === 'right'
          ? { status: 403, json: { detail: 'Verify your email before signing in.', code: 'email_unverified' } }
          : { status: 401, json: { detail: 'Incorrect email or password.' } },
    });
    const e401 = (await auth.login('e', 'wrong').catch((x: unknown) => x)) as AuthError;
    expect([e401.status, e401.message, e401.code]).toEqual([401, 'Incorrect email or password.', undefined]);
    const e403 = (await auth.login('e', 'right').catch((x: unknown) => x)) as AuthError;
    expect([e403.status, e403.code]).toEqual([403, 'email_unverified']);
  });

  it('[REQ-058] 429 message shows wait time from Retry-After', async () => {
    mockFetch({ 'POST /api/auth/login': { status: 429, json: { detail: 'Too many requests' }, headers: { 'Retry-After': '120' } } });
    const e = (await auth.login('e', 'p').catch((x: unknown) => x)) as AuthError;
    expect(e.status).toBe(429);
    expect(e.message).toBe('Too many attempts. Try again in 2 minutes.');
    expect(waitText(retryAfterSeconds('1'))).toBe('Too many attempts. Try again in 1 second.');
    expect(waitText(retryAfterSeconds(null))).toBe('Too many attempts. Try again later.');
    expect(retryAfterSeconds(new Date(Date.now() + 90_000).toUTCString())).toBeGreaterThan(80);
  });

  it('network failure and non-json errors give readable messages', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(auth.me()).rejects.toThrow(/Could not reach the server/);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('oops', { status: 502 })));
    await expect(auth.me()).rejects.toThrow('Something went wrong. Try again.');
  });
});
