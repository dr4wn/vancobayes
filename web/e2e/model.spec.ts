import { expect, test } from '@playwright/test';

test('[REQ-033][REQ-027] model drawer shows citation, parameters and flags every unverified item', async ({ page, request }) => {
  const model = await (await request.get('/api/model')).json();
  await page.goto('/app');
  await page.getByRole('button', { name: 'Model info' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(model.citation)).toBeVisible();
  if (model.verification_caveat) await expect(dialog.getByTestId('verification-caveat')).toContainText(model.verification_caveat);
  if (model.doi) await expect(dialog.getByRole('link', { name: /doi:/ })).toHaveAttribute('href', `https://doi.org/${model.doi}`);
  for (const p of model.parameters) await expect(dialog.getByText(p.key, { exact: true }).first()).toBeVisible();

  const unverifiedCount =
    model.parameters.filter((p: { verified: boolean }) => !p.verified).length +
    model.iiv.filter((p: { verified: boolean }) => !p.verified).length +
    (model.residual.verified ? 0 : 1);
  expect(unverifiedCount).toBeGreaterThan(0); // model file has unverified items; guard against vacuous pass
  await expect(dialog.getByText('UNVERIFIED', { exact: true })).toHaveCount(unverifiedCount);
  if (model.unverified.length) {
    const callout = dialog.getByTestId('unverified-callout');
    for (const k of model.unverified) await expect(callout).toContainText(k);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
