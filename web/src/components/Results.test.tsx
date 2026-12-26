import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fx, withOverrides } from '@/test/fixtures';
import { fmt, probabilityText } from '@/lib/utils';
import { Results } from './Results';

describe('Results', () => {
  it('[REQ-031][REQ-021][REQ-074] metric cards show AUC24, CL, Vd (V1), half-life and CrCl with units and tabular numerals', () => {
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
    const breakdown = screen.getByTestId('current-probabilities');
    expect(breakdown).toHaveTextContent(`Below${probabilityText(res.current_regimen.p_below_target)}`);
    expect(breakdown).toHaveTextContent(`Within (PTA)${probabilityText(res.current_regimen.pta)}`);
    expect(breakdown).toHaveTextContent(`Above${probabilityText(res.current_regimen.p_above_target)}`);
    expect(aucCard).toHaveTextContent(`PTA ${probabilityText(res.current_regimen.pta)}`);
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

  it('[REQ-044][REQ-074] critical numerical_issue marks the estimate unreliable and withholds recommendations', () => {
    // injected: engine emits critical numerical_issue with empty recommendations; no sample triggers it
    const res = withOverrides(fx.estimate, {
      warnings: [{ code: 'numerical_issue', severity: 'critical', message: 'Optimizer did not converge.', field: null }],
      recommendations: [],
    });
    render(<Results res={res} loading={false} outdated={false} />);
    expect(screen.getByTestId('metric-auc')).toHaveTextContent('Unreliable estimate');
    expect(screen.queryByTestId('current-probabilities')).toBeNull();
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
    expect(screen.getByTestId('metric-auc')).toHaveTextContent(`PTA ${probabilityText(fx.estimate.current_regimen.pta)}`);
  });
  it('[REQ-065][REQ-066] two-level log-linear AUC sits beside the Bayesian AUC; disagreement uses the warning list', () => {
    // injected: no sample has a same-interval peak and trough at steady state
    const res = withOverrides(fx.estimate, {
      two_level_auc: { auc24: 371.4, kel_per_h: 0.08, cmax_mg_l: 30.2, cmin_mg_l: 12.9, relative_difference: -0.36, reason: null },
      warnings: [
        {
          code: 'auc_method_disagreement',
          severity: 'warning',
          message: 'Two-level log-linear AUC24 371 mg*h/L differs from the Bayesian AUC24 580 by -36% (limit 30%).',
          field: 'levels',
        },
      ],
    });
    render(<Results res={res} loading={false} outdated={false} />);
    expect(screen.getByTestId('two-level-auc')).toHaveTextContent('Two-level log-linear AUC24 (second opinion): 371 mg·h/L, −36% vs Bayesian');
    const item = within(screen.getByRole('region', { name: 'Warnings' })).getByText(/differs from the Bayesian AUC24/).closest('li')!;
    expect(item.dataset.severity).toBe('warning');
    expect(item).toHaveTextContent('Warning:');
  });

  it('[REQ-065] two-level line gives the reason when the method does not apply, and is absent without the field', () => {
    const res = fx.estimates.aki;
    const { unmount } = render(<Results res={res} loading={false} outdated={false} />);
    expect(screen.getByTestId('two-level-auc')).toHaveTextContent(`not computed, ${res.two_level_auc!.reason}.`);
    expect(screen.getByTestId('two-level-auc')).toHaveTextContent(/not at steady state/);
    unmount();
    render(<Results res={withOverrides(res, { two_level_auc: undefined })} loading={false} outdated={false} />);
    expect(screen.queryByTestId('two-level-auc')).not.toBeInTheDocument();
  });

  it('[REQ-069] shows the exact estimate provenance fields', () => {
    const res = fx.estimate;
    render(<Results res={res} loading={false} outdated={false} />);
    const card = screen.getByTestId('provenance');
    const value = (label: string) => within(card).getByText(label).nextElementSibling;
    expect(value('Version')).toHaveTextContent(res.provenance.app_version);
    expect(value('Build')).toHaveTextContent(res.provenance.git_sha);
    expect(value('Model SHA-256')).toHaveTextContent(res.provenance.model_sha256);
    expect(value('Request SHA-256')).toHaveTextContent(res.provenance.request_sha256);
    expect(value('Seed')).toHaveTextContent(String(res.provenance.seed));
  });
});
