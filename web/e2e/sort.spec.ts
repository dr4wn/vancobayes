import { expect, test, type Locator } from '@playwright/test';
import { loadSample } from './helpers';

const col = async (table: Locator, header: Locator) => {
  const i = await header.evaluate((el) => (el as HTMLTableCellElement).cellIndex + 1);
  return (await table.locator(`tbody tr td:nth-child(${i})`).allInnerTexts()).map((t) => Number(t.split(/\s/)[0]!.replace(/[,%]/g, '')));
};
const sorted = (a: number[], dir: 1 | -1) => a.every((v, i) => i === 0 || (v - a[i - 1]!) * dir >= 0);

test('[REQ-032] regimen table sorts by predicted AUC24 and by PTA', async ({ page }) => {
  await page.goto('/app');
  await loadSample(page, 'stable');
  const table = page.getByRole('region', { name: 'Regimen options table' });
  const auc = page.getByRole('columnheader', { name: /AUC24/ });
  const pta = page.getByRole('columnheader', { name: /PTA/ });
  await expect(pta).toHaveAttribute('aria-sort', 'descending');
  expect(sorted(await col(table, pta), -1)).toBe(true);

  await auc.getByRole('button').click();
  await expect(auc).toHaveAttribute('aria-sort', 'ascending');
  expect(sorted(await col(table, auc), 1)).toBe(true);
  await auc.getByRole('button').press('Enter');
  await expect(auc).toHaveAttribute('aria-sort', 'descending');
  expect(sorted(await col(table, auc), -1)).toBe(true);

  await pta.getByRole('button').click();
  await pta.getByRole('button').click();
  await expect(pta).toHaveAttribute('aria-sort', 'ascending');
  expect(sorted(await col(table, pta), 1)).toBe(true);
});
