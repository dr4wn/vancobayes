import { ApiValidationError, type ValidationError } from './client';

export type User = {
  email: string;
  display_name: string | null;
  email_verified: boolean;
  created_at: string;
  last_login_at: string | null;
  active_sessions: number;
};

type Message = { message: string };

export class AuthError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

// Retry-After is delta-seconds or an http date
export function retryAfterSeconds(h: string | null): number | null {
  if (!h) return null;
  const n = Number(h);
  if (Number.isFinite(n)) return Math.max(0, Math.ceil(n));
  const t = Date.parse(h);
  return Number.isNaN(t) ? null : Math.max(0, Math.ceil((t - Date.now()) / 1000));
}

export function waitText(s: number | null) {
  if (s == null) return 'Too many attempts. Try again later.';
  if (s < 60) return `Too many attempts. Try again in ${s} second${s === 1 ? '' : 's'}.`;
  const m = Math.ceil(s / 60);
  return `Too many attempts. Try again in ${m} minute${m === 1 ? '' : 's'}.`;
}

const GENERIC: Record<number, string> = {
  400: 'This link is invalid or has expired.',
  401: 'You need to sign in again.',
  403: 'This action is not allowed.',
};

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      // custom header is the csrf check; content-type only when a body is sent
      headers: method === 'POST' ? { 'X-Requested-With': 'fetch', ...(body !== undefined && { 'Content-Type': 'application/json' }) } : undefined,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new AuthError(0, 'Could not reach the server. Check your connection and try again.');
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as { detail?: unknown; code?: string };
  if (res.ok) return data as T;
  if (res.status === 422 && Array.isArray(data.detail)) throw new ApiValidationError(data.detail as ValidationError[]);
  if (res.status === 429) throw new AuthError(429, waitText(retryAfterSeconds(res.headers.get('Retry-After'))));
  const msg = typeof data.detail === 'string' ? data.detail : (GENERIC[res.status] ?? 'Something went wrong. Try again.');
  throw new AuthError(res.status, msg, data.code);
}

const post = <T>(path: string, body?: unknown) => call<T>('POST', `/api/auth/${path}`, body);

export const auth = {
  me: () => call<{ user: User }>('GET', '/api/auth/me'),
  signup: (b: { email: string; password: string; display_name?: string }) => post<Message>('signup', b),
  resendVerification: (email: string) => post<Message>('resend-verification', { email }),
  // password binds the link to whoever chose it at sign-up
  verifyEmail: (token: string, password: string) => post<Message>('verify-email', { token, password }),
  login: (email: string, password: string) => post<{ user: User }>('login', { email, password }),
  logout: () => post<void>('logout'),
  forgotPassword: (email: string) => post<Message>('forgot-password', { email }),
  resetPassword: (token: string, password: string) => post<Message>('reset-password', { token, password }),
  changePassword: (current_password: string, new_password: string) => post<Message>('change-password', { current_password, new_password }),
  logoutOthers: () => post<{ revoked: number }>('logout-others'),
  deleteAccount: (password: string) => post<void>('delete-account', { password }),
};
