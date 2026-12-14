import { expect, test } from '@playwright/test';
import { SAMPLES, expectResults, loadSample } from './helpers';

for (const id of SAMPLES) {
  test(`[REQ-036][REQ-030][REQ-031][REQ-028] sample "${id}" fills inputs and renders results`, async ({ page }) => {
    await page.goto('/app');
    await loadSample(page, id);
    await expect(page.getByLabel(/^Age/)).not.toHaveValue('');
    await expect(page.getByLabel('Dose 1 amount in mg')).not.toHaveValue('');
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(1);
    await expectResults(page);
    await expect(page.getByTestId('dialysis-status')).toHaveText(id === 'hemodialysis' ? 'Hemodialysis: yes' : 'Hemodialysis: no');
    // all numeric metric values use tabular numerals
    await expect(page.getByTestId('metric-auc').locator('.tabular-nums').first()).toHaveCSS('font-variant-numeric', 'tabular-nums');
  });
}

test('[REQ-052] /app?sample=<id> deep link loads the sample, estimates once and strips the param', async ({ page }) => {
  const estimates: string[] = [];
  page.on('request', (r) => r.url().endsWith('/api/estimate') && estimates.push(r.url()));
  const done = page.waitForResponse((r) => r.url().endsWith('/api/estimate'));
  await page.goto('/app?sample=hemodialysis');
  expect((await done).status()).toBe(200);
  await expect(page.getByTestId('metric-auc')).toBeVisible();
  await expect(page.getByTestId('dialysis-status')).toHaveText('Hemodialysis: yes');
  await expect(page).toHaveURL(/\/app$/);
  expect(estimates).toHaveLength(1);

  // unknown id: ignored, param still removed
  await page.goto('/app?sample=nope');
  await expect(page.getByRole('button', { name: 'Load sample patient' }).first()).toBeVisible();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByTestId('metric-auc')).toHaveCount(0);
});
