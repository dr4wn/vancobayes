import { expect, test } from '@playwright/test';
import { expectNoPageOverflow, expectNoSeriousAxe } from './helpers';

test('[REQ-072] reveal three synthetic errors and compare live estimates without changing calculator samples', async ({ page }) => {
  await page.goto('/app');
  await page.getByRole('link', { name: 'Teaching mode' }).click();
  await expect(page).toHaveURL(/\/learn$/);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [i, field] of ['Level 2 draw time (UTC)', 'Hemodialysis', 'Level 2 concentration'].entries()) {
    await page.getByText('Case ' + (i + 1), { exact: true }).click();
    const reveal = page.getByRole('button', { name: 'Reveal answer' });
    await expect(reveal).toBeDisabled();
    await page.getByRole('radio', { name: field }).check();
    await reveal.press('Enter');
    await expect(page.locator('main h2')).toHaveText('Correct · ' + field);
    await expect(page.getByText('Corrected entry')).toBeVisible();
    const medians = await page.locator('main strong.text-xl').allTextContents();
    expect(new Set(medians).size).toBe(2);
    await expectNoPageOverflow(page, field);
    await expectNoSeriousAxe(page);
  }
  await page.goto('/app?sample=stable');
  await expect(page.getByTestId('metric-auc')).toBeVisible();
  await expect(page.getByLabel('Level 2 concentration in mg/L')).toHaveValue('27.3');
});
