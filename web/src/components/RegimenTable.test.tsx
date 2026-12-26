import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { fx } from '@/test/fixtures';
import { RegimenTable } from './RegimenTable';

const aucs = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((r) => Number(within(r).getAllByRole('cell')[4]!.textContent!.split(' ')[0]!.replace(/,/g, '')));
const ptas = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((r) => Number(within(r).getAllByRole('cell')[8]!.textContent!.replace('%', '')));
const isSorted = (a: number[], dir: 1 | -1) => a.every((v, i) => i === 0 || (v - a[i - 1]!) * dir >= 0);

describe('RegimenTable', () => {
  it.each([
    [2, 500, 'below'], [2, 800, 'in'], [2, 1200, 'in'], [0.5, 500, 'above'], [0.5, 250, 'in'],
  ] as const)('[REQ-073] MIC %s, AUC %s puts the median %s target', (mic, median, position) => {
    const row = fx.estimate.recommendations[0]!;
    render(<RegimenTable rows={[{ ...row, auc24: { ...row.auc24, median } }]}
      target={{ ...fx.estimate.target, mic_mg_l: mic }} />);
    expect(screen.getByText(`Median ${position} target`)).toBeVisible();
  });

  it('[REQ-073][REQ-074] keeps three choices through sorting and compares intervals and changes on a shared scale', async () => {
    const user = userEvent.setup();
    const rows = fx.estimate.recommendations.slice(0, 4);
    const current = { ...fx.estimate.current_regimen, dose_mg: 1000, p_below_target: 1, pta: 0, p_above_target: 0, auc24_ss: { median: 400, p05: 250, p95: 540 } };
    rows[0] = { ...rows[0]!, p_below_target: 0.15, pta: 0.75, p_above_target: 0.1, auc24: { median: 500, p05: 310, p95: 680 }, flags: ['high_trough'] };
    render(<RegimenTable rows={rows} current={current} target={{ ...fx.estimate.target, mic_mg_l: 2 }} />);
    const boxes = screen.getAllByRole('checkbox');
    for (const box of boxes.slice(0, 3)) await user.click(box);
    expect(boxes[3]).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /AUC24/ }));
    expect(boxes[0]).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'View comparison' }));
    const panel = screen.getByRole('region', { name: 'Compare with current regimen' });
    expect(panel).toHaveFocus();
    expect(panel).toHaveTextContent('Shaded target = 800–1200');
    expect(panel).toHaveTextContent('[310.0–680.0]');
    expect(panel).toHaveTextContent('+100.0 (+25.0%)');
    expect(panel).toHaveTextContent('+75.0 pp');
    expect(panel).toHaveTextContent('-85.0 pp');
    expect(panel).toHaveTextContent('+10.0 pp');
    expect(panel).toHaveTextContent('Trough > 20');
    expect(panel).not.toHaveTextContent(/NaN|Infinity/);
    expect(within(panel).getAllByRole('columnheader')).toHaveLength(5);
    await user.click(boxes[1]!);
    expect(boxes[3]).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(panel).not.toBeInTheDocument();
  });

  it('[REQ-032] sorts by predicted AUC24 and by PTA via keyboard-operable headers with aria-sort', async () => {
    const user = userEvent.setup();
    render(<RegimenTable rows={fx.estimate.recommendations} target={fx.estimate.target} />);
    const ptaHeader = screen.getByRole('columnheader', { name: /PTA/ });
    const aucHeader = screen.getByRole('columnheader', { name: /AUC24/ });
    expect(ptaHeader).toHaveAttribute('aria-sort', 'descending');
    expect(isSorted(ptas(), -1)).toBe(true);

    // keyboard: focus header button and press Enter
    within(aucHeader).getByRole('button').focus();
    await user.keyboard('{Enter}');
    expect(aucHeader).toHaveAttribute('aria-sort', 'ascending');
    expect(ptaHeader).toHaveAttribute('aria-sort', 'none');
    expect(isSorted(aucs(), 1)).toBe(true);

    await user.keyboard(' ');
    expect(aucHeader).toHaveAttribute('aria-sort', 'descending');
    expect(isSorted(aucs(), -1)).toBe(true);

    await user.click(within(ptaHeader).getByRole('button'));
    expect(ptaHeader).toHaveAttribute('aria-sort', 'descending');
    await user.click(within(ptaHeader).getByRole('button'));
    expect(ptaHeader).toHaveAttribute('aria-sort', 'ascending');
    expect(isSorted(ptas(), 1)).toBe(true);
  });

  it('[REQ-032][REQ-023] shows flags as badges', () => {
    const rows = [
      { ...fx.estimate.recommendations[0]!, flags: ['high_trough', 'high_daily_dose'] as ('high_trough' | 'high_daily_dose')[] },
    ];
    render(<RegimenTable rows={rows} target={fx.estimate.target} />);
    expect(screen.getByText('Trough > 20')).toBeInTheDocument();
    expect(screen.getByText('High daily dose')).toBeInTheDocument();
  });
});
