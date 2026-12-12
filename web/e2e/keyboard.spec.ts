import { expect, test, type Page } from '@playwright/test';

async function tabTo(page: Page, name: RegExp, max = 40) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    const label = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el ? (el.getAttribute('aria-label') ?? el.innerText ?? '') : '';
    });
    if (name.test(label)) return;
  }
  throw new Error(`could not tab to ${name}`);
}

test('[REQ-037] keyboard-only flow: load sample, estimate, open and close model drawer', async ({ page }) => {
  await page.goto('/');
  await tabTo(page, /Load sample patient/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  const first = page.waitForResponse((r) => r.url().endsWith('/api/estimate'));
  await page.keyboard.press('Enter');
  expect((await first).status()).toBe(200);
  await expect(page.getByTestId('metric-auc')).toBeVisible();

  const again = page.waitForResponse((r) => r.url().endsWith('/api/estimate'));
  await page.keyboard.press('Control+Enter');
  expect((await again).status()).toBe(200);

  await tabTo(page, /Model info/);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Model info' })).toBeFocused();
});
