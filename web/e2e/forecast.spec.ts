import { expect, test } from '@playwright/test';
import { loadSample } from './helpers';

test('[REQ-070] compares an explicit no-dose forecast with a user-proposed regimen', async ({ page }) => {
  await page.goto('/app');
  await loadSample(page, 'stable');
  const panel = page.getByTestId('forecast-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel('Proposed dose (mg)')).toHaveValue('1250');
  await panel.getByLabel('Proposed dose (mg)').fill('1000');

  const done = page.waitForResponse((response) => {
    if (!response.url().endsWith('/api/estimate')) return false;
    const body = response.request().postDataJSON() as { forecast?: object };
    return body.forecast != null;
  });
  await panel.getByRole('button', { name: 'Compare scenarios' }).click();
  const response = await done;
  expect(response.status()).toBe(200);
  const sent = response.request().postDataJSON() as {
    forecast: {
      start_time: string;
      proposed_regimen: { dose_mg: number; first_dose_time: string; interval_h: number; number_of_doses: number };
    };
  };
  expect(Date.parse(sent.forecast.start_time)).toBe(Date.parse('2026-03-04T10:30:00Z'));
  expect(Date.parse(sent.forecast.proposed_regimen.first_dose_time)).toBe(Date.parse('2026-03-04T10:30:00Z'));
  expect(sent.forecast.proposed_regimen).toMatchObject({ dose_mg: 1000, interval_h: 12, number_of_doses: 4 });

  const exposure = page.getByTestId('forecast-exposure');
  await expect(exposure).toContainText('No additional doses');
  await expect(exposure).toContainText('User-proposed regimen');
  await expect(exposure).toContainText('AUC, first 24 h');
  await expect(exposure).toContainText('AUC, first 48 h');
  const chart = page.getByTestId('conc-chart');
  await expect(chart.locator('.series-forecast-none path.recharts-line-curve')).toHaveCount(1);
  await expect(chart.locator('.series-forecast-proposed path.recharts-line-curve')).toHaveCount(1);
  await expect(chart.locator('.forecast-start')).toHaveCount(1);
  await expect(chart.locator('.dose-history').first()).toBeVisible();
  await expect(chart.locator('.dose-proposed').first()).toBeVisible();

  await page.getByLabel(/^Age/).fill('60');
  await expect(page.getByTestId('forecast-panel')).toHaveCount(0);
  await expect(page.getByTestId('outdated')).toBeVisible();
  await expect(chart.locator('.series-forecast-proposed')).toHaveCount(0);
});
