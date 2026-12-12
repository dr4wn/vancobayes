import { expect, test } from '@playwright/test';
import { SAMPLES, expectResults, loadSample } from './helpers';

for (const id of SAMPLES) {
  test(`[REQ-036][REQ-030][REQ-031][REQ-028] sample "${id}" fills inputs and renders results`, async ({ page }) => {
    await page.goto('/');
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
