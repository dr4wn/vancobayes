import { expect, test } from '@playwright/test';
import type { EstimateResponse } from '../src/api/client';
import { loadSample } from './helpers';

test('[REQ-074] all regimen probabilities follow their rows into comparison', async ({ page }) => {
  await page.goto('/app');
  const response = page.waitForResponse(r => r.url().endsWith('/api/estimate'));
  await loadSample(page, 'stable');
  const result: EstimateResponse = await (await response).json();
  const table = page.getByRole('region', { name: 'Regimen options table' });
  const headers = await table.getByRole('columnheader').allInnerTexts();
  const rows = table.locator('tbody tr');
  await expect(rows).toHaveCount(result.recommendations.length);
  const percent = (p: number) => `${Number((100 * p).toFixed(2))}%`;
  const fields = ['p_below_target', 'pta', 'p_above_target'] as const;
  const labels = ['Below', 'PTA', 'Above'];
  for (const row of await rows.all()) {
    const cells = await row.getByRole('cell').allInnerTexts();
    const regimen = result.recommendations.find(r =>
      r.dose_mg === Number(cells[headers.indexOf('Dose (mg)')]!.replace(',', '')) &&
      cells[headers.indexOf('Interval')] === `q${r.interval_h}h`,
    )!;
    expect(labels.map(label => cells[headers.indexOf(label)])).toEqual(fields.map(key => percent(regimen[key])));
  }

  const first = rows.first();
  const selected = await first.getByRole('cell').allInnerTexts();
  await first.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'View comparison' }).click();
  const comparison = page.getByRole('region', { name: 'Steady-state comparison' });
  for (const [i, label] of ['Below target', 'Within (PTA)', 'Above target'].entries()) {
    const values = comparison.getByRole('rowheader', { name: label }).locator('..').getByRole('cell');
    await expect(values.first()).toContainText(percent(result.current_regimen[fields[i]!]));
    await expect(values.last()).toContainText(selected[headers.indexOf(labels[i]!)]!);
  }
});
