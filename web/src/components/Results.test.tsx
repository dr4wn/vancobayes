import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fx } from '@/test/fixtures';
import { Results } from './Results';

const req = fx.samples[0]!.request;

describe('Results', () => {
  it('[REQ-031][REQ-021] metric cards show AUC24, CL, Vd (V1), half-life and CrCl with units and tabular numerals', () => {
    render(<Results res={fx.estimate} req={req} loading={false} outdated={false} />);
    const p = (n: string) => fx.estimate.parameters.find((x) => x.name === n)!;
    const cases = [
      ['metric-auc', String(fx.estimate.current_regimen.auc24_ss.median), 'mg·h/L'],
      ['metric-cl', p('CL').median.toFixed(1), 'L/h'],
      ['metric-vd', p('V1').median.toFixed(1), 'L'],
      ['metric-hl', p('half_life').median.toFixed(1), 'h'],
      ['metric-crcl', fx.estimate.crcl.crcl_ml_min.toFixed(0), 'mL/min'],
    ] as const;
    for (const [id, value, unit] of cases) {
      const card = screen.getByTestId(id);
      expect(within(card).getByText(value)).toBeInTheDocument();
      expect(within(card).getByText(unit)).toBeInTheDocument();
      expect(card.querySelector('.tabular-nums')).not.toBeNull();
    }
    expect(screen.getByTestId('metric-auc')).toHaveTextContent(/90% CI/);
    expect(screen.getByTestId('metric-crcl')).toHaveTextContent(/actual weight/);
    expect(screen.getByTestId('loading-dose')).toHaveTextContent(`${fx.estimate.loading_dose.dose_mg.toLocaleString('en-US')} mg`);
  });
});
