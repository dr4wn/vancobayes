import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { expectNoPageOverflow, expectNoSeriousAxe, mainNav, openNav } from './helpers';

// real api: mail arrives as json files in the outbox dir the api was started with
const OUTBOX = process.env.VANCOBAYES_MAIL_OUTBOX;
test.skip(!OUTBOX, 'VANCOBAYES_MAIL_OUTBOX not set (start the api with the same outbox)');

const PW1 = 'copper lantern tidal orbit';
const PW2 = 'violet harbor gravel sonnet';
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// api trusts X-Real-IP from loopback proxy (vite); a fresh client ip per test keeps per-ip throttles from leaking across runs
test.beforeEach(async ({ page }) => {
  const b = () => Math.floor(Math.random() * 250) + 1;
  await page.setExtraHTTPHeaders({ 'X-Real-IP': `10.${b()}.${b()}.${b()}` });
});

type Mail = { to: string; text: string; sent_at: string };

// all matching links for one recipient, oldest first (sent_at, then file name which starts with a timestamp)
function readLinks(to: string, route: string, since: number): string[] {
  return fs
    .readdirSync(OUTBOX!)
    .sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(OUTBOX!, f), 'utf8')) as Mail)
    .filter((m) => m.to === to && Date.parse(m.sent_at) >= since - 1000)
    .sort((x, y) => Date.parse(x.sent_at) - Date.parse(y.sent_at))
    .flatMap((m) => {
      const hit = m.text.match(new RegExp(`https?://[^\\s]+(${route}\\?token=[\\w-]+)`));
      return hit ? [hit[1]!] : [];
    });
}

async function mailLinks(to: string, route: string, since: number, count = 1): Promise<string[]> {
  await expect.poll(() => readLinks(to, route, since).length, { message: `${count} ${route} mail(s) for ${to}`, timeout: 10_000 }).toBeGreaterThanOrEqual(count);
  return readLinks(to, route, since);
}

const mailLink = async (to: string, route: string, since: number) => (await mailLinks(to, route, since)).at(-1)!;

// verify page asks for the sign-up password; token is gone from the address bar before submit
async function verify(page: Page, link: string, password: string) {
  await page.goto(link);
  await expect(page).toHaveURL(/\/verify-email$/);
  await expect(page.getByText('Confirm your password to finish creating your account.')).toBeVisible();
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Verify email' }).click();
}

async function signUp(page: Page, email: string, name = '', password = PW1) {
  await page.goto('/signup');
  await page.getByLabel('Email').fill(email);
  if (name) await page.getByLabel('Display name').fill(name);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email.' })).toBeVisible();
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function accountMenu(page: Page, item: 'Account settings' | 'Sign out') {
  await openNav(page);
  await mainNav(page).getByRole('button', { name: 'Account' }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

test('[REQ-054][REQ-056][REQ-057][REQ-061][REQ-062] sign up, verify, sign in, change password, sign out, delete', async ({ page }) => {
  test.setTimeout(120_000);
  const email = `e2e-${uid()}@example.com`;
  const start = Date.now();

  await signUp(page, email, 'Ada');
  await expectNoSeriousAxe(page);

  // token stripped from address bar after verification
  await page.goto(await mailLink(email, '/verify-email', start));
  await expect(page).toHaveURL(/\/verify-email$/);
  await expectNoSeriousAxe(page);
  await page.getByLabel('Password', { exact: true }).fill(PW1);
  await page.getByRole('button', { name: 'Verify email' }).click();
  await expect(page.getByText('Email verified.')).toBeVisible();
  await expectNoSeriousAxe(page);
  await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/login$/);
  await signIn(page, email, PW1);
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome, Ada' })).toBeVisible();
  await expect(page.getByText('Verified', { exact: true })).toBeVisible();
  await expect(page.getByTestId('active-sessions')).toHaveText('1');
  await expectNoPageOverflow(page, 'on /home');
  await expectNoSeriousAxe(page);

  // session cookie is httponly and nothing auth-related lands in web storage
  const cookie = (await page.context().cookies()).find((c) => c.name.endsWith('vb_session'));
  expect(cookie?.httpOnly).toBe(true);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toMatch(/session|token/i);

  await accountMenu(page, 'Account settings');
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Account settings' })).toBeVisible();
  await expectNoPageOverflow(page, 'on /account');
  await expectNoSeriousAxe(page);

  // wrong current password: generic 401 message, nothing changes
  await page.getByLabel('Current password', { exact: true }).fill('not my password at all');
  await page.getByLabel('New password', { exact: true }).fill(PW2);
  await page.getByLabel('Confirm new password', { exact: true }).fill(PW2);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Current password', { exact: true }).fill(PW1);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Password changed. Other sessions were signed out.')).toBeVisible();

  await page.getByRole('button', { name: 'Sign out other sessions' }).click();
  await expect(page.getByText(/Signed out of \d+ other sessions?\./)).toBeVisible();

  await accountMenu(page, 'Sign out');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('You have signed out.')).toBeVisible();
  await openNav(page);
  await expect(mainNav(page).getByRole('link', { name: 'Sign in' })).toBeVisible();

  // protected route round trip: old password fails generically, new one returns to /account
  await page.goto('/account');
  await expect(page).toHaveURL(/\/login\?next=%2Faccount$/);
  await signIn(page, email, PW1);
  await expect(page.getByRole('alert')).toHaveText('Incorrect email or password.');
  await signIn(page, email, PW2);
  await expect(page).toHaveURL(/\/account$/);

  await page.getByLabel('Password', { exact: true }).fill(PW2);
  await page.getByRole('button', { name: 'Delete account' }).click();
  await expect(page.getByText('Confirm that you understand this cannot be undone.').first()).toBeVisible();
  await page.getByLabel('I understand this cannot be undone').check();
  await page.getByRole('button', { name: 'Delete account' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('Your account was deleted.')).toBeVisible();

  await page.goto('/login');
  await signIn(page, email, PW2);
  await expect(page.getByRole('alert')).toHaveText('Incorrect email or password.');
});

test('[REQ-055] signup, login and forgot-password responses do not reveal whether an account exists', async ({ page }) => {
  const email = `e2e-${uid()}@example.com`;
  await signUp(page, email);
  // same email again: identical screen
  await signUp(page, email);

  await page.goto('/login');
  await signIn(page, `nobody-${uid()}@example.com`, PW1);
  await expect(page.getByRole('alert')).toHaveText('Incorrect email or password.');
  await expectNoSeriousAxe(page);

  for (const who of [email, `nobody-${uid()}@example.com`]) {
    await page.goto('/forgot-password');
    await page.getByLabel('Email').fill(who);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByText(/If an account exists for that address, we sent a link/)).toBeVisible();
  }
  await expectNoSeriousAxe(page);
});

test('[REQ-056] unverified account: correct password shows verify notice with resend', async ({ page }) => {
  const email = `e2e-${uid()}@example.com`;
  await signUp(page, email);
  await page.goto('/login');
  await signIn(page, email, PW1);
  await expect(page.getByRole('alert')).toContainText('Verify your email');
  await page.getByRole('button', { name: 'Resend verification email' }).click();
  await expect(page.getByText(/we sent a new link/)).toBeVisible();
  await expectNoSeriousAxe(page);
});

test('[REQ-060] password reset via emailed link strips token, then old password fails and new one works', async ({ page }) => {
  const email = `e2e-${uid()}@example.com`;
  const start = Date.now();
  await signUp(page, email);
  await verify(page, await mailLink(email, '/verify-email', start), PW1);
  await expect(page.getByText('Email verified.')).toBeVisible();

  await page.goto('/forgot-password');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByText(/If an account exists/)).toBeVisible();

  const link = await mailLink(email, '/reset-password', start);
  await page.goto(link);
  await expect(page).toHaveURL(/\/reset-password$/);
  await expectNoSeriousAxe(page);
  // client-side checks first: short and mismatched
  await page.getByLabel('New password', { exact: true }).fill('short');
  await page.getByRole('button', { name: 'Set new password' }).click();
  await expect(page.getByTestId('error-summary')).toBeVisible();
  await expect(page.getByLabel('New password', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('New password', { exact: true }).fill(PW2);
  await page.getByLabel('Confirm new password', { exact: true }).fill(PW2);
  await page.getByRole('button', { name: 'Set new password' }).click();
  await expect(page.getByText('Password changed.')).toBeVisible();

  // link is single use
  await page.goto(link);
  await page.getByLabel('New password', { exact: true }).fill(PW1);
  await page.getByLabel('Confirm new password', { exact: true }).fill(PW1);
  await page.getByRole('button', { name: 'Set new password' }).click();
  await expect(page.getByRole('alert')).toHaveText('This reset link is invalid or has expired.');

  await page.goto('/login');
  await signIn(page, email, PW1);
  await expect(page.getByRole('alert')).toHaveText('Incorrect email or password.');
  // open redirect attempt on real sign in lands on /home
  await page.goto(`/login?next=${encodeURIComponent('//evil.example/x')}`);
  await signIn(page, email, PW2);
  await expect(page).toHaveURL(/^http:\/\/localhost(:\d+)?\/home$/);
});

test('[REQ-054] server password policy errors map to the field and summary', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('Email').fill(`e2e-${uid()}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill('aaaaaaaaaaaaaaaaaaaa');
  await page.getByLabel('Confirm password', { exact: true }).fill('aaaaaaaaaaaaaaaaaaaa');
  await page.getByRole('button', { name: 'Create account' }).click();
  const summary = page.getByTestId('error-summary');
  await expect(summary).toBeVisible();
  await expect(summary).toBeFocused();
  const pw = page.getByLabel('Password', { exact: true });
  await expect(pw).toHaveAttribute('aria-invalid', 'true');
  const describedBy = (await pw.getAttribute('aria-describedby'))!.split(' ');
  expect(describedBy).toContain('f-password-err');
  await expectNoSeriousAxe(page);
});

test('[REQ-056] pre-registration takeover: attacker link plus victim password does not verify; attacker password never signs in', async ({ browser }) => {
  test.setTimeout(90_000);
  const email = `e2e-victim-${uid()}@example.com`;
  const ATTACKER_PW = 'attacker owns this passphrase';
  const start = Date.now();
  const ip = () => `10.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}`;
  const attacker = await browser.newPage({ extraHTTPHeaders: { 'X-Real-IP': ip() } });
  const victim = await browser.newPage({ extraHTTPHeaders: { 'X-Real-IP': ip() } });

  // attacker registers victim's address first, victim signs up second: two mails, oldest is attacker's
  await signUp(attacker, email, '', ATTACKER_PW);
  await mailLinks(email, '/verify-email', start, 1);
  await signUp(victim, email, '', PW1);
  const [attackerLink, victimLink] = await mailLinks(email, '/verify-email', start, 2);
  expect(attackerLink).not.toBe(victimLink);

  // victim opens attacker's link and types own password: generic 400, account stays unverified
  await verify(victim, attackerLink!, PW1);
  await expect(victim.getByRole('alert')).toHaveText('This link is invalid or has expired.');
  await expect(victim.getByRole('region', { name: 'Request a new link' })).toBeVisible();
  await expect(victim.getByText('Email verified.')).toHaveCount(0);
  await victim.goto('/login');
  await signIn(victim, email, PW1);
  await expect(victim.getByRole('alert')).toBeVisible();
  await expect(victim).toHaveURL(/\/login$/);

  // attacker password must not sign in, before or after the victim verifies with own link
  await attacker.goto('/login');
  await signIn(attacker, email, ATTACKER_PW);
  await expect(attacker.getByRole('alert')).toBeVisible();
  await expect(attacker).toHaveURL(/\/login$/);

  await verify(victim, victimLink!, PW1);
  await expect(victim.getByText('Email verified.')).toBeVisible();

  await attacker.goto('/login');
  await signIn(attacker, email, ATTACKER_PW);
  await expect(attacker.getByRole('alert')).toHaveText('Incorrect email or password.');
  await expect(attacker).toHaveURL(/\/login$/);
  // attacker's own link is dead too
  await verify(attacker, attackerLink!, ATTACKER_PW);
  await expect(attacker.getByRole('alert')).toHaveText('This link is invalid or has expired.');

  await victim.goto('/login');
  await signIn(victim, email, PW1);
  await expect(victim).toHaveURL(/\/home$/);
  await attacker.close();
  await victim.close();
});
