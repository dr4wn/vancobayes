import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAMPLES, expectNoPageOverflow, expectNoSeriousAxe, loadSample } from './helpers';

// same dir as visual.spec.ts
const OUT = process.env.SCREENSHOT_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/screenshots');

const banner = (page: Page) => page.getByText('Educational demo. Not for clinical use.').first();

test('[REQ-050] no page overflow on load and banner visible', async ({ page }) => {
  await page.goto('/app');
  await expect(page.getByRole('button', { name: 'Estimate', exact: true })).toBeVisible();
  await expect(banner(page)).toBeVisible();
  await expect(banner(page)).toBeInViewport();
  await expectNoPageOverflow(page, 'on load');
  await expectNoSeriousAxe(page);
});

test('[REQ-073][REQ-050] comparison chart fits a phone and all three option columns are reachable', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/app');
  await loadSample(page, 'stable');
  const choices = page.getByRole('checkbox', { name: /^Compare / });
  for (let i = 0; i < 3; i++) await choices.nth(i).check();
  await expect(choices.nth(3)).toBeDisabled();
  await page.getByRole('button', { name: 'View comparison' }).click();
  const panel = page.getByRole('region', { name: 'Compare with current regimen' });
  await expect(panel).toBeFocused();
  await expect(panel.getByRole('figure')).toBeVisible();
  for (const header of await panel.getByRole('columnheader', { name: /Option/ }).all()) {
    await header.scrollIntoViewIfNeeded();
    await expect(header).toBeInViewport({ ratio: 0.9 });
  }
  await expectNoPageOverflow(page, 'with all three regimen options selected');
  await expectNoSeriousAxe(page);
});

for (const id of SAMPLES) {
  test(`[REQ-050] sample "${id}": no overflow, regimen columns reachable, dose fields fit`, async ({ page }) => {
    await page.goto('/app');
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

test('[REQ-050] model drawer: content fits width, scroll regions focusable, axe clean', async ({ page }) => {
  await page.goto('/app');
  await page.getByRole('button', { name: 'Model info' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('unverified-callout')).toBeVisible();
  // sheet body is overflow-y-auto so overflow-x computes to auto: wide content pans whole drawer
  const { sw, cw } = await dialog.locator('.overflow-y-auto').evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
  expect(sw, 'drawer body scrollWidth vs clientWidth').toBeLessThanOrEqual(cw);
  await expectNoPageOverflow(page, 'with drawer open');
  await expectNoSeriousAxe(page);
});

for (const width of [360, 320]) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height: 800 } });

    test(`[REQ-050] fields not clipped, long warnings wrap, no overflow at ${width} px`, async ({ page }) => {
      // long unbroken token in a warning must wrap, not widen the page
      await page.route('**/api/estimate', async (route) => {
        const json = await (await route.fetch()).json();
        json.warnings.push({ code: 'numerical_issue', severity: 'warning', message: `Estimation: ${'x_'.repeat(80)}`, field: null });
        await route.fulfill({ json });
      });
      await page.goto('/app');
      await loadSample(page, 'stable');
      await expectNoPageOverflow(page, `after estimate at ${width} px`);
      await expect(banner(page)).toBeVisible();
      const short = await page.locator('input[type="datetime-local"], select').evaluateAll((els) =>
        els.flatMap((el) => {
          const c = el.cloneNode(true) as HTMLElement;
          c.removeAttribute('id');
          Object.assign(c.style, { fieldSizing: 'content', width: 'auto', position: 'absolute', visibility: 'hidden' });
          el.parentElement!.appendChild(c);
          const need = c.getBoundingClientRect().width;
          c.remove();
          const have = el.getBoundingClientRect().width;
          // field-sizing over-reports datetime by ~11 px (picker indicator), 16 px slack
          return have + 16 < need ? [`${el.getAttribute('aria-label') ?? el.id}: ${Math.round(have)} < ${Math.round(need)}`] : [];
        }),
      );
      expect(short, 'clipped datetime/select fields').toEqual([]);
    });
  });
}

test.describe('screenshot', () => {
  test.use({ deviceScaleFactor: 2 });
  test('[REQ-050] results at 390 px: axe clean and screenshot', async ({ page }) => {
    await page.goto('/app');
    await loadSample(page, 'stable');
    await expect(banner(page)).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/mobile-results.png`, fullPage: true, animations: 'disabled' });
    await expectNoSeriousAxe(page);
  });
});
