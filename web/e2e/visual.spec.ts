import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSample, type SampleId } from './helpers';

const OUT = process.env.SCREENSHOT_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/screenshots');

const VIEWS: { name: string; modal?: boolean; setup: (page: Page) => Promise<void> }[] = [
  { name: 'empty', setup: async () => {} },
  ...(['stable', 'aki', 'hemodialysis'] as SampleId[]).map((id) => ({
    name: `results-${id}`,
    setup: (page: Page) => loadSample(page, id),
  })),
  {
    name: 'model-drawer',
    modal: true,
    setup: async (page) => {
      await loadSample(page, 'stable');
      await page.getByRole('button', { name: 'Model info' }).click();
      await expect(page.getByRole('dialog').getByRole('heading', { name: 'Citation' })).toBeVisible();
    },
  },
  {
    name: 'validation-error',
    setup: async (page) => {
      await loadSample(page, 'stable');
      await page.getByLabel('Dose 1 amount in mg').fill('1.5');
      await page.getByRole('button', { name: 'Estimate', exact: true }).click();
      await expect(page.getByTestId('error-summary')).toBeVisible();
    },
  },
];

for (const theme of ['light', 'dark'] as const) {
  test.describe(`${theme} theme`, () => {
    test.use({ colorScheme: theme, deviceScaleFactor: 2, viewport: { width: 1440, height: 900 } });
    for (const view of VIEWS) {
      test(`[REQ-001][REQ-037] ${view.name} (${theme}): screenshot and axe scan`, async ({ page }) => {
        await page.addInitScript((t) => localStorage.setItem('vb-theme', t), theme);
        await page.goto('/app');
        await view.setup(page);
        await expect(page.getByText('Educational demo. Not for clinical use.').first()).toBeVisible();
        // drop focus ring left by menus so screenshots stay clean
        if (!view.modal) await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await page.waitForTimeout(250);
        await page.screenshot({ path: `${OUT}/${view.name}-${theme}.png`, fullPage: !view.modal, animations: 'disabled' });

        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        const bad = axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
        expect(bad.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`)).toEqual([]);
      });
    }
  });
}
