import { render, screen } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { forecastFixture, fx } from '@/test/fixtures';
import { ChartLegend, ConcChart } from './ConcChart';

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
    expect(screen.getByText(`Css,avg equivalent of AUC24/MIC ${t.auc_low}–${t.auc_high}`)).toBeInTheDocument();
    expect(screen.getByText('extrapolation')).toBeInTheDocument();
    // visually hidden data table for screen readers
    expect(screen.getAllByRole('row')).toHaveLength(fx.estimate.observations.length + 1);
  });

  it('[REQ-070] overlays both forecast scenarios, uncertainty bands and the explicit start marker', () => {
    const { container } = render(
      <>
        <ChartLegend forecast />
        <ConcChart res={fx.estimate} forecast={forecastFixture} />
      </>,
    );
    expect(container.querySelector('.series-forecast-none path.recharts-line-curve')).toHaveAttribute('stroke-dasharray', '6 4');
    expect(container.querySelector('.series-forecast-proposed path.recharts-line-curve')).not.toHaveAttribute('stroke-dasharray');
    expect(container.querySelector('.series-forecast-none-band path.recharts-area-area')).not.toBeNull();
    expect(container.querySelector('.series-forecast-proposed-band path.recharts-area-area')).not.toBeNull();
    expect(container.querySelector('.forecast-start')).not.toBeNull();
    expect(container.querySelectorAll('.dose-history')).toHaveLength(forecastFixture.recorded_doses.length);
    expect(container.querySelectorAll('.dose-proposed')).toHaveLength(forecastFixture.proposed_regimen.dose_start_times.length);
    expect(screen.getByText('No additional doses')).toBeInTheDocument();
    expect(screen.getByText('User-proposed regimen')).toBeInTheDocument();
    expect(screen.getByText('Recorded dose infusions')).toBeInTheDocument();
    expect(screen.getByText('Proposed dose infusions')).toBeInTheDocument();
    expect(screen.getByTestId('conc-chart')).toHaveAttribute('aria-label', expect.stringMatching(/user-proposed regimen/i));
  });
});
