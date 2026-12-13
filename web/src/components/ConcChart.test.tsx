import { render, screen } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fx } from '@/test/fixtures';
import { ConcChart } from './ConcChart';

describe('ConcChart', () => {
  // without ResizeObserver recharts keeps initialDimension instead of measuring 0 in jsdom
  const ro = globalThis.ResizeObserver;
  beforeAll(() => {
    // @ts-expect-error test-only removal
    delete globalThis.ResizeObserver;
  });
  afterAll(() => {
    globalThis.ResizeObserver = ro;
  });

  it('[REQ-030][REQ-040] renders posterior median, 90% band, dashed prior, observed points, target band and extrapolation marker', () => {
    const { container } = render(<ConcChart res={fx.estimate} />);
    const chart = screen.getByTestId('conc-chart');
    expect(chart).toHaveAttribute('role', 'img');
    expect(chart.getAttribute('aria-label')).toMatch(/90% interval/);

    const posterior = container.querySelector('.series-posterior path.recharts-line-curve');
    expect(posterior).not.toBeNull();
    expect(posterior).toHaveAttribute('stroke', 'var(--chart-line)');
    expect(posterior).not.toHaveAttribute('stroke-dasharray');

    const prior = container.querySelector('.series-prior path.recharts-line-curve');
    expect(prior).toHaveAttribute('stroke-dasharray', '5 4');

    expect(container.querySelector('.series-band path.recharts-area-area')).toHaveAttribute('fill', 'var(--chart-band)');
    expect(container.querySelectorAll('.obs-point')).toHaveLength(fx.estimate.observations.length);

    expect(container.querySelector('.recharts-reference-area-rect[fill="var(--chart-target)"]')).not.toBeNull();
    const t = fx.estimate.target;
    expect(screen.getByText(`Css,avg equivalent of AUC ${t.auc_low}–${t.auc_high}`)).toBeInTheDocument();
    expect(screen.getByText('extrapolation')).toBeInTheDocument();
    // visually hidden data table for screen readers
    expect(screen.getAllByRole('row')).toHaveLength(fx.estimate.observations.length + 1);
  });
});
