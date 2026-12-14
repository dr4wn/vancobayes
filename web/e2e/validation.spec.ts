import { expect, test } from '@playwright/test';
import { loadSample } from './helpers';

test('[REQ-003][REQ-034] dose entered in grams is rejected and shown next to the input', async ({ page }) => {
  await page.goto('/app');
  await loadSample(page, 'stable');
  const dose = page.getByLabel('Dose 1 amount in mg');
  await dose.fill('1.5');
  const res = page.waitForResponse((r) => r.url().endsWith('/api/estimate'));
  await page.getByRole('button', { name: 'Estimate', exact: true }).click();
  expect((await res).status()).toBe(422);
  await expect(dose).toHaveAttribute('aria-invalid', 'true');
  const errId = await dose.getAttribute('aria-describedby');
  await expect(page.locator(`[id="${errId}"]`)).toContainText(/gram|mg|milligram/i);
  await expect(page.getByTestId('error-summary')).toContainText('Dose 1');
});
