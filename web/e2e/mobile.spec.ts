import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAMPLES, loadSample } from './helpers';

// same dir as visual.spec.ts
const OUT = process.env.SCREENSHOT_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/screenshots');

async function expectNoPageOverflow(page: Page, when: string) {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw, `page scrollWidth vs clientWidth ${when}`).toBeLessThanOrEqual(cw);
}

async function expectNoSeriousAxe(page: Page) {
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  const bad = axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`)).toEqual([]);
}

const banner = (page: Page) => page.getByText('Educational demo. Not for clinical use.').first();

test('[REQ-050] no page overflow on load and banner visible', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Estimate', exact: true })).toBeVisible();
  await expect(banner(page)).toBeVisible();
  await expect(banner(page)).toBeInViewport();
  await expectNoPageOverflow(page, 'on load');
  await expectNoSeriousAxe(page);
});

for (const id of SAMPLES) {
  test(`[REQ-050] sample "${id}": no overflow, regimen columns reachable, dose fields fit`, async ({ page }) => {
    await page.goto('/');
    await loadSample(page, id);
    await expectNoPageOverflow(page, `after ${id} estimate`);
    await expect(banner(page)).toBeVisible();

    const vw = page.viewportSize()!.width;
    const doseFields = page.getByLabel(/^Dose \d+ (start time|amount in mg|infusion duration in hours)$/);
    expect(await doseFields.count()).toBeGreaterThanOrEqual(3);
    for (const f of await doseFields.all()) {
      const box = (await f.boundingBox())!;
      expect(box.x, `${await f.getAttribute('aria-label')} left edge`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${await f.getAttribute('aria-label')} right edge`).toBeLessThanOrEqual(vw);
    }

    const table = page.getByRole('region', { name: 'Regimen options table' });
    const headers = table.getByRole('columnheader');
    const names = (await headers.allInnerTexts()).map((t) => t.trim());
    expect(names).toEqual(expect.arrayContaining([expect.stringMatching(/AUC24/), 'PTA']));
    for (const h of await headers.all()) {
      await h.scrollIntoViewIfNeeded();
      await expect(h).toBeVisible();
      await expect(h).toBeInViewport({ ratio: 0.9 });
    }
    // scrolling stays inside table container
    await expectNoPageOverflow(page, `after scrolling ${id} regimen table`);
  });
}

test.describe('screenshot', () => {
  test.use({ deviceScaleFactor: 2 });
  test('[REQ-050] results at 390 px: axe clean and screenshot', async ({ page }) => {
    await page.goto('/');
    await loadSample(page, 'stable');
    await expect(banner(page)).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/mobile-results.png`, fullPage: true, animations: 'disabled' });
    await expectNoSeriousAxe(page);
  });
});
