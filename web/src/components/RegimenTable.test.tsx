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
    .map((r) => Number(within(r).getAllByRole('cell')[7]!.textContent!.replace('%', '')));
const isSorted = (a: number[], dir: 1 | -1) => a.every((v, i) => i === 0 || (v - a[i - 1]!) * dir >= 0);

describe('RegimenTable', () => {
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
