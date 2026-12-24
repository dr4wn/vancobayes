import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, type EstimateResponse } from '@/api/client';
import { isoToLocal } from '@/lib/time';
import { forecastFixture, fx, mockApi, withOverrides } from '@/test/fixtures';
import { ForecastPanel } from './ForecastPanel';

afterEach(() => vi.restoreAllMocks());

describe('ForecastPanel', () => {
  it('[REQ-070] derives deterministic defaults, sends an explicit proposal and shows paired 24/48 h exposure', async () => {
    const response = withOverrides(fx.estimate, { forecast: forecastFixture });
    const calls = mockApi(() => ({ json: response }));
    const onForecast = vi.fn();
    const request = fx.samples.find((sample) => sample.id === 'stable')!.request;
    const user = userEvent.setup();
    render(<ForecastPanel request={request} onForecast={onForecast} />);

    const expectedStart = isoToLocal('2026-03-04T10:30:00Z');
    expect(screen.getByLabelText('Forecast starts (local)')).toHaveValue(expectedStart);
    expect(screen.getByLabelText('First proposed dose (local)')).toHaveValue(expectedStart);
    expect(screen.getByLabelText('Proposed dose (mg)')).toHaveValue(1250);
    expect(screen.getByLabelText('Interval (hours)')).toHaveValue(12);
    expect(screen.getByLabelText('Infusion duration (hours)')).toHaveValue(1.5);
    expect(screen.getByLabelText('Number of doses')).toHaveValue(4);

    await user.click(screen.getByRole('button', { name: 'Compare scenarios' }));
    const result = await screen.findByTestId('forecast-exposure');
    expect(result).toHaveTextContent('No additional doses');
    expect(result).toHaveTextContent('User-proposed regimen');
    expect(result).toHaveTextContent('180');
    expect(result).toHaveTextContent('1,050');
    expect(onForecast).toHaveBeenLastCalledWith(forecastFixture, response.provenance);
    const sent = calls.find((call) => call.url.endsWith('/api/estimate'))!.body as typeof request & {
      forecast: { start_time: string; proposed_regimen: { first_dose_time: string; number_of_doses: number } };
    };
    expect(Date.parse(sent.forecast.start_time)).toBe(Date.parse('2026-03-04T10:30:00Z'));
    expect(Date.parse(sent.forecast.proposed_regimen.first_dose_time)).toBe(Date.parse('2026-03-04T10:30:00Z'));
    expect(sent.forecast.proposed_regimen.number_of_doses).toBe(4);
  });

  it('[REQ-070] clears a displayed forecast when its inputs change', async () => {
    mockApi(() => ({ json: withOverrides(fx.estimate, { forecast: forecastFixture }) }));
    const user = userEvent.setup();
    render(<ForecastPanel request={fx.samples[0]!.request} onForecast={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Compare scenarios' }));
    expect(await screen.findByTestId('forecast-exposure')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Proposed dose (mg)'));
    await user.type(screen.getByLabelText('Proposed dose (mg)'), '1000');
    expect(screen.queryByTestId('forecast-exposure')).not.toBeInTheDocument();
  });

  it('[REQ-070] ignores a pending response after a forecast input changes', async () => {
    let finish!: (response: EstimateResponse) => void;
    vi.spyOn(api, 'estimate').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const onForecast = vi.fn();
    const onPendingChange = vi.fn();
    const user = userEvent.setup();
    render(
      <ForecastPanel
        request={fx.samples[0]!.request}
        onForecast={onForecast}
        onPendingChange={onPendingChange}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Compare scenarios' }));
    expect(screen.getByRole('button', { name: 'Comparing scenarios…' })).toBeDisabled();
    expect(onPendingChange).toHaveBeenLastCalledWith(true);
    await user.clear(screen.getByLabelText('Proposed dose (mg)'));
    await user.type(screen.getByLabelText('Proposed dose (mg)'), '1000');
    finish(withOverrides(fx.estimate, { forecast: forecastFixture }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Compare scenarios' })).toBeEnabled());
    expect(screen.queryByTestId('forecast-exposure')).not.toBeInTheDocument();
    expect(onForecast.mock.calls.some(([value]) => value === forecastFixture)).toBe(false);
    expect(onPendingChange).toHaveBeenLastCalledWith(false);
  });
});
