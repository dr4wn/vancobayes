import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = process.env.SCREENSHOT_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/screenshots');

async function expectAxeClean(page: Page) {
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  const bad = axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`)).toEqual([]);
}

async function expectNoOverflow(page: Page) {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw, 'page scrollWidth vs clientWidth').toBeLessThanOrEqual(cw);
}

// open every faq disclosure so axe and screenshots cover answers too
const openFaq = (page: Page) => page.locator('#faq details').evaluateAll((ds) => ds.forEach((d) => d.setAttribute('open', '')));

test('[REQ-051] landing states purpose, validation and limitations with banner', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Estimate vancomycin AUC24 from measured levels/);
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.getByText('Educational demo. Not for clinical use.').first()).toBeVisible();
  await expect(page.getByRole('img', { name: /Calculator results for a synthetic patient/ })).toBeVisible();
  const table = page.getByTestId('evidence-table');
  await expect(table.getByRole('row', { name: /^RMSE/ }).getByRole('cell')).toHaveText(['45.8%', '32.7%', '30.7%']);
  await expect(page.getByRole('heading', { name: 'What it cannot do' })).toBeVisible();
  // in-page anchor from hero reaches evidence
  await page.getByRole('link', { name: 'See how it was validated' }).click();
  await expect(page.getByRole('heading', { name: /simulation study/ })).toBeInViewport();
});

test('[REQ-051] primary CTA opens the calculator, secondary opens sign-up', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Open the calculator' }).first().click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('button', { name: 'Estimate', exact: true })).toBeVisible();
  await page.goBack();
  await page.getByRole('main').getByRole('link', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/signup$/);
});

test('[REQ-051] synthetic case link opens calculator with that sample estimated', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('list', { name: 'Synthetic cases' }).getByRole('link', { name: 'Acute kidney injury' }).click();
  await expect(page).toHaveURL(/\/app/);
  await expect(page.getByTestId('metric-auc')).toBeVisible();
});

test('[REQ-051] faq disclosures toggle with keyboard', async ({ page }) => {
  await page.goto('/');
  const d = page.locator('#faq details').first();
  await d.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(d).toHaveAttribute('open', '');
  await expect(d.getByText(/not a medical device/)).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  for (const [name, viewport] of [
    ['desktop', { width: 1440, height: 900 }],
    ['mobile', { width: 390, height: 844 }],
  ] as const) {
    test.describe(`${name} ${theme}`, () => {
      test.use({ viewport, deviceScaleFactor: 2, colorScheme: theme });
      test(`[REQ-051][REQ-050] landing ${name} ${theme}: axe clean, no overflow, screenshot`, async ({ page }) => {
        await page.addInitScript((t) => localStorage.setItem('vb-theme', t), theme);
        await page.goto('/');
        const shot = page.getByTestId(`hero-shot-${theme}`);
        await expect(shot).toBeVisible();
        await expect.poll(() => shot.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
        // narrow crop below 640 px
        expect(await shot.evaluate((i: HTMLImageElement) => i.currentSrc)).toMatch(name === 'mobile' ? /-narrow\.webp$/ : /-(light|dark)\.webp$/);
        await openFaq(page);
        await expectNoOverflow(page);
        await expectAxeClean(page);
        await page.waitForTimeout(200);
        await page.screenshot({ path: `${OUT}/site-landing-${name}-${theme}.png`, fullPage: true, animations: 'disabled' });
      });
    });
  }
}

test.describe('320 px', () => {
  test.use({ viewport: { width: 320, height: 700 } });
  test('[REQ-050] landing has no horizontal overflow at 320 px', async ({ page }) => {
    await page.goto('/');
    await openFaq(page);
    await expectNoOverflow(page);
  });
});
