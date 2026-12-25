import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export const SAMPLES = [
  'stable', 'aki', 'hemodialysis', 'obesity', 'low-scr', 'augmented', 'ckd', 'prior', 'delayed', 'paired',
] as const;
export type SampleId = (typeof SAMPLES)[number];

export async function loadSample(page: Page, id: SampleId) {
  const done = page.waitForResponse((r) => r.url().endsWith('/api/estimate'));
  await page.getByRole('button', { name: 'Load sample patient' }).first().click();
  await page.locator(`[data-sample="${id}"]`).click();
  const res = await done;
  expect(res.status(), `estimate for sample ${id}`).toBe(200);
  await expect(page.getByTestId('metric-auc')).toBeVisible();
}

export async function expectResults(page: Page) {
  for (const id of ['metric-auc', 'metric-cl', 'metric-vd', 'metric-hl', 'metric-crcl']) await expect(page.getByTestId(id)).toBeVisible();
  const chart = page.getByTestId('conc-chart');
  await expect(chart.locator('.series-posterior path.recharts-line-curve')).toHaveCount(1);
  await expect(chart.locator('.series-prior path.recharts-line-curve')).toHaveAttribute('stroke-dasharray', /\d/);
  await expect(chart.locator('.series-band path.recharts-area-area')).toHaveCount(1);
  await expect(page.getByText(/Css,avg equivalent of AUC/)).toBeVisible();
  const rows = page.getByRole('region', { name: 'Regimen options table' }).locator('tbody tr');
  expect(await rows.count()).toBeGreaterThan(0);
  await expect(page.getByTestId('error-summary')).toHaveCount(0);
}

export async function expectNoPageOverflow(page: Page, when: string) {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw, `page scrollWidth vs clientWidth ${when}`).toBeLessThanOrEqual(cw);
}

export async function expectNoSeriousAxe(page: Page) {
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  const bad = axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`)).toEqual([]);
}

// header links sit behind the menu disclosure below 900 px
export async function openNav(page: Page) {
  const menu = page.getByRole('button', { name: 'Menu' });
  if ((await menu.isVisible()) && (await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
}

export const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Main' });
