import { expect, test, type Page } from '@playwright/test';
import { expectNoPageOverflow, expectNoSeriousAxe, mainNav, openNav } from './helpers';

const PUBLIC: [path: string, title: string][] = [
  ['/', 'VancoBayes: Bayesian vancomycin dosing, educational demo'],
  ['/app', 'Calculator · VancoBayes'],
  ['/contact', 'Contact · VancoBayes'],
  ['/no-such-page', 'Page not found · VancoBayes'],
];
// account pages removed (D-061): old links land on the not-found page
const REMOVED = ['/login', '/signup', '/verify-email?token=x', '/forgot-password', '/reset-password?token=x', '/home', '/account'];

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
});

test('[REQ-052] retired /learn links show the not-found page', async ({ page }) => {
  await expectPage(page, '/learn', 'Page not found · VancoBayes');
});

test('[REQ-052] removed account routes show the not-found page', async ({ page }) => {
  for (const path of REMOVED) {
    await page.goto(path);
    await expect(page).toHaveTitle('Page not found · VancoBayes');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  }
});

test('[REQ-052] titles are distinct per route', () => {
  const titles = PUBLIC.map(([, t]) => t);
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
  await mainNav(page).getByRole('link', { name: 'Contact' }).click();
  await expect(page).toHaveTitle('Contact · VancoBayes');
  await page.goBack();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page).toHaveTitle('Calculator · VancoBayes');
  await page.getByRole('link', { name: 'VancoBayes', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('[REQ-052] skip link moves focus to main content', async ({ page }) => {
  await page.goto('/contact');
  await expect(page.getByRole('heading', { level: 1, name: 'Contact' })).toBeVisible();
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
    for (const [path] of PUBLIC) {
      await page.goto(path);
      await expect(page.locator('main#main h1').first()).toBeVisible();
      await expectNoPageOverflow(page, `on ${path} at ${width} px`);
    }
  });
}
