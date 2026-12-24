import { expect, test } from '@playwright/test';
import { loadSample } from './helpers';

test('[REQ-071] prints a current monochrome dosing note and withholds stale or pending content', async ({ page }) => {
  await page.goto('/app');
  await loadSample(page, 'stable');

  const button = page.getByRole('button', { name: 'Print dosing note' });
  await expect(button).toBeEnabled();
  const note = page.getByTestId('dosing-note');
  await expect(note).toBeHidden();

  await page.emulateMedia({ media: 'print' });
  await expect(note).toBeVisible();
  await expect(note).toContainText('Accepted patient inputs');
  await expect(note).toContainText('Recorded doses');
  await expect(note).toContainText('Assumptions');
  await expect(note).toContainText('Model citation');
  await expect(note).toContainText('Estimate provenance');
  await expect(note).toContainText('Educational demo. Not for clinical use.');
  await expect(note).toContainText('No engine warnings were returned');
  const watermark = await note.evaluate((element) => getComputedStyle(element, '::before').content);
  expect(watermark).toContain('EDUCATIONAL DEMO');
  expect(
    await page.locator('h1', { hasText: 'Vancomycin AUC calculator' }).evaluate((element) => getComputedStyle(element).visibility),
  ).toBe('hidden');
  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
  expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).toHaveLength(1);

  await page.emulateMedia({ media: 'screen' });
  await page.getByLabel(/^Age/).fill('60');
  await expect(button).toBeDisabled();
  await expect(page.getByTestId('dosing-note')).toHaveCount(0);

  const reestimated = page.waitForResponse((candidate) => candidate.url().endsWith('/api/estimate'));
  await page.getByRole('button', { name: 'Estimate', exact: true }).click();
  expect((await reestimated).status()).toBe(200);
  await expect(button).toBeEnabled();
  const panel = page.getByTestId('forecast-panel');
  await page.route('**/api/estimate', async (route) => {
    const body = route.request().postDataJSON() as { forecast?: unknown };
    if (body.forecast) await new Promise((resolve) => setTimeout(resolve, 250));
    await route.continue();
  });
  const response = page.waitForResponse((candidate) => candidate.url().endsWith('/api/estimate'));
  await panel.getByRole('button', { name: 'Compare scenarios' }).click();
  await expect(button).toBeDisabled();
  await expect(page.getByTestId('dosing-note')).toHaveCount(0);
  expect((await response).status()).toBe(200);
  await expect(button).toBeEnabled();
  await expect(page.getByTestId('dosing-note')).toHaveCount(1);
});
