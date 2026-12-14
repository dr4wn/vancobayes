import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = process.env.SCREENSHOT_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/screenshots');

async function expectAxeClean(page: Page) {
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  const bad = axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`)).toEqual([]);
}

async function expectNoOverflow(page: Page) {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw, 'page scrollWidth vs clientWidth').toBeLessThanOrEqual(cw);
}

async function fill(page: Page) {
  await page.getByLabel('Name', { exact: true }).fill('E2E tester');
  await page.getByLabel('Email', { exact: true }).fill('e2e-contact@example.com');
  await page.getByLabel('Message', { exact: true }).fill('Automated end-to-end test message, synthetic data only.');
}

const submit = (page: Page) => page.getByRole('button', { name: 'Send message' }).click();

test('[REQ-053] contact page warns about patient data, axe clean, client validation', async ({ page }) => {
  await page.goto('/contact');
  await expect(page.getByRole('heading', { level: 1, name: 'Contact' })).toBeVisible();
  await expect(page.getByRole('note', { name: /patient information/i })).toContainText('Do not include patient information.');
  await expect(page.getByText('Educational demo. Not for clinical use.').first()).toBeVisible();
  await expectAxeClean(page);
  let posted = false;
  page.on('request', (r) => r.url().endsWith('/api/contact') && (posted = true));
  await page.getByLabel('Message', { exact: true }).fill('short');
  await expect(page.getByText('5 / 5000')).toBeVisible();
  await submit(page);
  const alert = page.getByTestId('contact-error');
  await expect(alert).toContainText('3 fields need attention');
  await expect(alert).toBeFocused();
  await expect(page.getByLabel('Message', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await expectAxeClean(page);
  expect(posted).toBe(false);
  // honeypot never in tab order
  await page.getByLabel('Message', { exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Send message' })).toBeFocused();
});

test('[REQ-053] submit against the real api shows focused confirmation', async ({ page, request }) => {
  const probe = await request.post('/api/contact', { headers: { 'X-Requested-With': 'fetch' }, data: {} });
  test.skip(probe.status() === 404 || probe.status() === 405 || probe.status() >= 500, `contact endpoint not available (${probe.status()})`);
  await page.goto('/contact');
  await fill(page);
  const req = page.waitForRequest((r) => r.url().endsWith('/api/contact') && r.method() === 'POST');
  const res = page.waitForResponse((r) => r.url().endsWith('/api/contact'));
  await submit(page);
  const sent = await req;
  expect(sent.headers()['x-requested-with']).toBe('fetch');
  expect(sent.postDataJSON()).toEqual({
    name: 'E2E tester',
    email: 'e2e-contact@example.com',
    message: 'Automated end-to-end test message, synthetic data only.',
    website: '',
  });
  const status = (await res).status();
  test.skip(status === 429, 'rate limited by earlier runs');
  expect(status).toBe(202);
  const panel = page.getByTestId('contact-sent');
  await expect(panel).toContainText('Message sent.');
  await expect(panel).toBeFocused();
  await expectAxeClean(page);
});

test('[REQ-053] 422 field errors from server are shown next to fields', async ({ page }) => {
  await page.route('**/api/contact', (route) =>
    route.fulfill({
      status: 422,
      json: {
        detail: [{ loc: ['body', 'message'], msg: 'Message must be 10 to 5000 characters.', type: 'value_error' }],
        disclaimer: 'Educational demo. Not for clinical use.',
      },
    }),
  );
  await page.goto('/contact');
  await fill(page);
  await submit(page);
  await expect(page.getByTestId('contact-error')).toContainText('Message must be 10 to 5000 characters.');
  await expect(page.locator('#contact-message-err')).toHaveText('Message must be 10 to 5000 characters.');
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('Automated end-to-end test message, synthetic data only.');
});

test('[REQ-053] 429 shows retry message; network failure keeps typed text', async ({ page }) => {
  await page.route('**/api/contact', (route) => route.fulfill({ status: 429, headers: { 'Retry-After': '120' }, json: { detail: 'Too many requests' } }));
  await page.goto('/contact');
  await fill(page);
  await submit(page);
  await expect(page.getByTestId('contact-error')).toContainText('Too many messages from this connection. Please try again in 2 minutes.');

  await page.unroute('**/api/contact');
  await page.route('**/api/contact', (route) => route.abort('internetdisconnected'));
  await submit(page);
  await expect(page.getByTestId('contact-error')).toContainText('Could not send. Check your connection and try again.');
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('E2E tester');
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('Automated end-to-end test message, synthetic data only.');
});

for (const theme of ['light', 'dark'] as const) {
  for (const [name, viewport] of [
    ['desktop', { width: 1440, height: 900 }],
    ['mobile', { width: 390, height: 844 }],
  ] as const) {
    test.describe(`${name} ${theme}`, () => {
      test.use({ viewport, deviceScaleFactor: 2, colorScheme: theme });
      test(`[REQ-053][REQ-050] contact ${name} ${theme}: axe clean, no overflow, screenshot`, async ({ page }) => {
        await page.addInitScript((t) => localStorage.setItem('vb-theme', t), theme);
        await page.goto('/contact');
        await expect(page.getByRole('heading', { level: 1, name: 'Contact' })).toBeVisible();
        await expectNoOverflow(page);
        await expectAxeClean(page);
        await page.screenshot({ path: `${OUT}/site-contact-${name}-${theme}.png`, fullPage: true, animations: 'disabled' });
      });
    });
  }
}
