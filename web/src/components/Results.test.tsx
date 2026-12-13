import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fx, withOverrides } from '@/test/fixtures';
import { fmt, pct } from '@/lib/utils';
import { Results } from './Results';

describe('Results', () => {
  it('[REQ-031][REQ-021] metric cards show AUC24, CL, Vd (V1), half-life and CrCl with units and tabular numerals', () => {
    const res = fx.estimate;
    render(<Results res={res} loading={false} outdated={false} />);
    const p = (n: string) => res.parameters.find((x) => x.name === n)!;
    const auc = res.current_regimen.auc24_ss;
    const cases = [
      ['metric-auc', fmt(auc.median, 0), 'mg·h/L'],
      ['metric-cl', fmt(p('CL').median), 'L/h'],
      ['metric-vd', fmt(p('V1').median), 'L'],
      ['metric-hl', fmt(p('half_life').median), 'h'],
      ['metric-crcl', fmt(res.crcl.crcl_ml_min, 0), 'mL/min'],
    ] as const;
    for (const [id, value, unit] of cases) {
      const card = screen.getByTestId(id);
      expect(within(card).getByText(value)).toBeInTheDocument();
      expect(within(card).getByText(unit)).toBeInTheDocument();
      expect(card.querySelector('.tabular-nums')).not.toBeNull();
    }
    const aucCard = screen.getByTestId('metric-auc');
    expect(aucCard).toHaveTextContent(`90% CI ${fmt(auc.p05, 0)}–${fmt(auc.p95, 0)}`);
    expect(aucCard).toHaveTextContent(`PTA ${pct(res.current_regimen.pta)}`);
    expect(screen.getByTestId('metric-crcl')).toHaveTextContent(/actual weight/);
    expect(screen.getByTestId('loading-dose')).toHaveTextContent(`${res.loading_dose.dose_mg.toLocaleString('en-US')} mg`);
  });

  it('[REQ-028][REQ-031] aki fixture renders its own AUC and flags high-trough regimens', () => {
    const res = fx.estimates.aki;
    render(<Results res={res} loading={false} outdated={false} />);
    expect(within(screen.getByTestId('metric-auc')).getByText(fmt(res.current_regimen.auc24_ss.median, 0))).toBeInTheDocument();
    expect(screen.getByTestId('dialysis-status')).toHaveTextContent('Hemodialysis: no');
    const flagged = res.recommendations.filter((r) => r.flags.includes('high_trough')).length;
    expect(screen.queryAllByText('Trough > 20')).toHaveLength(flagged);
  });

  it('[REQ-028][REQ-005][REQ-034] hemodialysis fixture shows the dialysis warning and dialysis status', () => {
    const res = fx.estimates.hemodialysis;
    render(<Results res={res} loading={false} outdated={false} />);
    const w = res.warnings.find((x) => x.code === 'dialysis_check')!;
    const item = within(screen.getByRole('region', { name: 'Warnings' })).getByText(w.message).closest('li')!;
    expect(item.dataset.severity).toBe(w.severity);
    expect(screen.getByTestId('dialysis-status')).toHaveTextContent('Hemodialysis: yes');
    expect(within(screen.getByTestId('metric-auc')).getByText(fmt(res.current_regimen.auc24_ss.median, 0))).toBeInTheDocument();
  });

  it('[REQ-044] critical numerical_issue marks the estimate unreliable and withholds recommendations', () => {
    // injected: engine emits critical numerical_issue with empty recommendations; no sample triggers it
    const res = withOverrides(fx.estimate, {
      warnings: [{ code: 'numerical_issue', severity: 'critical', message: 'Optimizer did not converge.', field: null }],
      recommendations: [],
    });
    render(<Results res={res} loading={false} outdated={false} />);
    expect(screen.getByTestId('metric-auc')).toHaveTextContent('Unreliable estimate');
    expect(screen.getByTestId('metric-auc')).not.toHaveTextContent(/PTA/);
    expect(within(screen.getByTestId('current-regimen')).getByText('n/a')).toBeInTheDocument();
    expect(screen.getByText(/Recommendations withheld/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Regimen options table' })).not.toBeInTheDocument();
  });

  it('[REQ-047] target_unreachable with no recommendations says no regimen reaches the target', () => {
    // injected: real samples all have reachable targets
    const res = withOverrides(fx.estimate, {
      warnings: [{ code: 'target_unreachable', severity: 'warning', message: 'No candidate regimen reaches the target.', field: null }],
      recommendations: [],
    });
    render(<Results res={res} loading={false} outdated={false} />);
    expect(screen.getByText('No practical regimen reaches the target.')).toBeInTheDocument();
    expect(screen.getByText(/No candidate regimen reaches the target/)).toBeInTheDocument();
    expect(screen.getByTestId('metric-auc')).toHaveTextContent(`PTA ${pct(fx.estimate.current_regimen.pta)}`);
  });
});
