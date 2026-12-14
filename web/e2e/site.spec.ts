import { expect, test, type Page } from '@playwright/test';
import { expectNoPageOverflow, expectNoSeriousAxe, mainNav, openNav } from './helpers';

const PUBLIC: [path: string, title: string][] = [
  ['/', 'VancoBayes: Bayesian vancomycin dosing, educational demo'],
  ['/app', 'Calculator · VancoBayes'],
  ['/contact', 'Contact · VancoBayes'],
  ['/login', 'Sign in · VancoBayes'],
  ['/signup', 'Create account · VancoBayes'],
  ['/verify-email', 'Verify email · VancoBayes'],
  ['/forgot-password', 'Forgot password · VancoBayes'],
  ['/reset-password', 'Reset password · VancoBayes'],
  ['/no-such-page', 'Page not found · VancoBayes'],
];
const SIGNED_IN: [string, string][] = [
  ['/home', 'Home · VancoBayes'],
  ['/account', 'Account settings · VancoBayes'],
];

const USER = {
  email: 'e2e-mock@example.com',
  display_name: 'Mock User',
  email_verified: true,
  created_at: '2026-12-01T10:00:00Z',
  last_login_at: '2026-12-13T09:30:00Z',
  active_sessions: 2,
};

// stand-in session: only /me is faked, every other request hits the real api
const fakeSession = (page: Page) => page.route('**/api/auth/me', (r) => r.fulfill({ json: { user: USER } }));

async function expectPage(page: Page, path: string, title: string) {
  await page.goto(path);
  await expect(page).toHaveTitle(title);
  await expect(page.locator('main#main h1').first()).toBeVisible();
  await expect(page.getByRole('note', { name: 'Disclaimer' })).toHaveText('Educational demo. Not for clinical use.');
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('contentinfo')).toBeAttached();
  await expect(page.locator('main')).toHaveCount(1);
  await expectNoPageOverflow(page, `on ${path}`);
  await expectNoSeriousAxe(page);
}

test.describe('[REQ-052] every route renders with layout, title and no axe or overflow issues', () => {
  for (const [path, title] of PUBLIC) test(`${path}`, ({ page }) => expectPage(page, path, title));
  for (const [path, title] of SIGNED_IN) {
    test(`${path} (signed in) [REQ-061]`, async ({ page }) => {
      await fakeSession(page);
      await expectPage(page, path, title);
    });
  }
});

test('[REQ-052] titles are distinct per route', () => {
  const titles = [...PUBLIC, ...SIGNED_IN].map(([, t]) => t);
  expect(new Set(titles).size).toBe(titles.length);
});

test('[REQ-052] unknown route shows not-found page with links back', async ({ page }) => {
  await page.goto('/definitely/missing');
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'Calculator' }).click();
  await expect(page).toHaveURL(/\/app$/);
});

test('[REQ-052] header navigation is client-side, moves focus to main, sets title and supports back', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));
  await openNav(page);
  await mainNav(page).getByRole('link', { name: 'Calculator' }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page).toHaveTitle('Calculator · VancoBayes');
  await expect(page.locator('#main')).toBeFocused();
  // nav may be collapsed on mobile, so query dom not accessibility tree
  await expect(page.locator('#site-nav a[href="/app"]')).toHaveAttribute('aria-current', 'page');
  // no full reload
  expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);

  await openNav(page);
  await mainNav(page).getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveTitle('Sign in · VancoBayes');
  await page.goBack();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page).toHaveTitle('Calculator · VancoBayes');
  await page.getByRole('link', { name: 'VancoBayes', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('[REQ-052] skip link moves focus to main content', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
});

test.describe('390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('[REQ-050][REQ-052] mobile nav is a disclosure: hidden by default, toggles, closes on navigation and Escape', async ({ page }) => {
    await page.goto('/');
    const menu = page.getByRole('button', { name: 'Menu' });
    const nav = mainNav(page);
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(nav).toBeHidden();
    await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await expect(nav.getByRole('link', { name: 'Contact' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Create account' })).toBeVisible();
    await expectNoPageOverflow(page, 'with menu open');
    await expectNoSeriousAxe(page);
    await nav.getByRole('link', { name: 'Contact' }).click();
    await expect(page).toHaveURL(/\/contact$/);
    await expect(menu).toHaveAttribute('aria-expanded', 'false');

    await menu.click();
    await nav.getByRole('link', { name: 'Calculator' }).focus();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(menu).toBeFocused();
  });

  test('[REQ-050] calculator toolbar stays outside the menu on /app', async ({ page }) => {
    await page.goto('/app');
    await expect(page.getByRole('button', { name: 'Load sample patient' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Model info' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Switch to dark theme' }).or(page.getByRole('button', { name: 'Switch to light theme' }))).toBeVisible();
  });
});

for (const width of [320, 390]) {
  test(`[REQ-050] no horizontal overflow at ${width} px on any page`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await fakeSession(page);
    for (const [path] of [...PUBLIC.filter(([p]) => p !== '/login' && p !== '/signup'), ...SIGNED_IN]) {
      await page.goto(path);
      await expect(page.locator('main#main h1').first()).toBeVisible();
      await expectNoPageOverflow(page, `on ${path} at ${width} px`);
    }
    await page.unroute('**/api/auth/me');
    for (const path of ['/login', '/signup']) {
      await page.goto(path);
      await expect(page.locator('main#main h1').first()).toBeVisible();
      await expectNoPageOverflow(page, `on ${path} at ${width} px`);
    }
  });
}

test('[REQ-061] protected routes send anonymous users to sign in with next', async ({ page }) => {
  for (const path of ['/home', '/account']) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(path)}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  }
});

test('[REQ-061] signed-in users visiting /login or /signup go to /home; unsafe next values stay on site', async ({ page, baseURL }) => {
  await fakeSession(page);
  const origin = new URL(baseURL!).origin;
  for (const next of ['//evil.example', '/\\evil.example', 'https://evil.example/', 'javascript:alert(1)', '%2F%2Fevil.example', '/%2F%2Fevil.example', '/%5Cevil.example', '/\t/evil.example']) {
    await page.goto(`/login?next=${encodeURIComponent(next)}`);
    await expect(page).toHaveURL(`${origin}/home`);
  }
  await page.goto(`/login?next=${encodeURIComponent('/account')}`);
  await expect(page).toHaveURL(`${origin}/account`);
  await page.goto('/signup');
  await expect(page).toHaveURL(`${origin}/home`);
});
