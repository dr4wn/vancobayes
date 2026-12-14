import { expect, test, type Locator, type Page } from '@playwright/test';

// tab until target itself holds focus; matching activeElement text matched <body> before first render
async function tabTo(page: Page, target: Locator, max = 40) {
  await expect(target).toBeVisible();
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error(`could not tab to ${target}`);
}

test('[REQ-037] keyboard-only flow: load sample, estimate, open and close model drawer', async ({ page }) => {
  await page.goto('/app');
  await tabTo(page, page.getByRole('button', { name: 'Load sample patient' }).first());
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  // menu may open before /api/samples resolves: wait for items, then Home focuses first enabled item
  const stable = page.locator('[data-sample="stable"]');
  await expect(stable).toBeVisible();
  await page.keyboard.press('Home');
  await expect(stable).toBeFocused();
  const first = page.waitForResponse((r) => r.url().endsWith('/api/estimate'));
  await page.keyboard.press('Enter');
  expect((await first).status()).toBe(200);
  await expect(page.getByTestId('metric-auc')).toBeVisible();

  const again = page.waitForResponse((r) => r.url().endsWith('/api/estimate'));
  await page.keyboard.press('Control+Enter');
  expect((await again).status()).toBe(200);

  const modelInfo = page.getByRole('button', { name: 'Model info' });
  await tabTo(page, modelInfo);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(modelInfo).toBeFocused();
});
