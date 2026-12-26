import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { forecastFixture, fx, mockApi, withOverrides } from '@/test/fixtures';
import { buildDosingNote, DosingNote } from './DosingNote';

afterEach(() => vi.restoreAllMocks());

describe('DosingNote', () => {
  it('[REQ-071][REQ-074] builds a deterministic note with accepted inputs, assumptions, every warning, citation and provenance', () => {
    const request = fx.samples.find((sample) => sample.id === 'stable')!.request;
    const result = withOverrides(fx.estimate, {
      warnings: [
        { code: 'stale_scr', severity: 'warning', message: 'SCr is stale.', field: 'patient.scr_measured_at' },
        { code: 'prior_only', severity: 'info', message: 'No levels supplied.', field: null },
      ],
    });
    const forecastProvenance = { ...result.provenance, request_sha256: 'f'.repeat(64) };
    const note = buildDosingNote(request, result, fx.model, forecastFixture, forecastProvenance);

    expect(note.patient).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: 'Serum creatinine', value: expect.stringContaining('mg/dL at') }),
      { label: 'Hemodialysis', value: 'No' },
    ]));
    expect(note.estimates.find(row => row.label === 'AUC24/MIC probabilities')?.value)
      .toMatch(/Below [\d.]+% · Within \(PTA\) [\d.]+% · Above [\d.]+%/);
    expect(note.doses).toHaveLength(request.doses.length);
    expect(note.levels).toHaveLength(request.levels!.length);
    expect(note.assumptions.map((row) => row.value).join(' ')).toContain('90% posterior-parameter intervals');
    expect(note.warnings).toEqual([
      { severity: 'warning', message: 'SCr is stale.' },
      { severity: 'info', message: 'No levels supplied.' },
    ]);
    expect(note.citation).toBe(fx.model.citation);
    expect(note.forecast).toEqual(expect.objectContaining({
      start: '2026-03-04T10:30:00Z',
      noDose24: expect.stringContaining('180'),
      proposed48: expect.stringContaining('1,050'),
    }));
    expect(note.provenance.find((row) => row.label === 'Base request SHA-256')?.value).toBe(result.provenance.request_sha256);
    expect(note.provenance.find((row) => row.label === 'Forecast request SHA-256')?.value).toBe('f'.repeat(64));
    expect(note.disclaimer).toBe(result.disclaimer);
    expect(note).not.toHaveProperty('generatedAt');
  });

  it('[REQ-074][REQ-044] withholds all target probabilities when the estimate is unreliable', () => {
    const result = withOverrides(fx.estimate, {
      warnings: [{ code: 'numerical_issue', severity: 'critical', message: 'Unreliable', field: null }],
      recommendations: [],
    });
    const note = buildDosingNote(fx.samples[0]!.request, result, fx.model, null, null);
    expect(note.estimates.find(row => row.label === 'AUC24/MIC probabilities')?.value)
      .toBe('Not reported because the estimate is unreliable');
  });

  it('[REQ-071] prints only a current note and removes the print payload while inputs or a forecast are pending', async () => {
    mockApi();
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const request = fx.samples.find((sample) => sample.id === 'stable')!.request;
    const user = userEvent.setup();
    const { rerender } = render(
      <DosingNote request={request} result={fx.estimate} forecast={forecastFixture} forecastProvenance={fx.estimate.provenance} disabled={false} forecastPending={false} />,
    );

    const button = screen.getByRole('button', { name: 'Print dosing note' });
    await waitFor(() => expect(button).toBeEnabled());
    const note = screen.getByTestId('dosing-note');
    expect(note).toHaveTextContent(fx.estimate.disclaimer);
    expect(note).toHaveTextContent(fx.model.citation);
    expect(note).toHaveTextContent('User-entered proposal');
    expect(within(note).getAllByText(/90% interval/).length).toBeGreaterThan(0);
    await user.click(button);
    expect(print).toHaveBeenCalledOnce();

    rerender(
      <DosingNote request={request} result={fx.estimate} forecast={null} forecastProvenance={null} disabled={true} forecastPending={false} />,
    );
    expect(screen.getByRole('button', { name: 'Print dosing note' })).toBeDisabled();
    expect(screen.getByText('Re-estimate the changed inputs before printing.')).toBeInTheDocument();
    expect(screen.queryByTestId('dosing-note')).not.toBeInTheDocument();

    rerender(
      <DosingNote request={request} result={fx.estimate} forecast={null} forecastProvenance={null} disabled={false} forecastPending={true} />,
    );
    expect(screen.getByRole('button', { name: 'Print dosing note' })).toBeDisabled();
    expect(screen.getByText(/forecast comparison to finish/i)).toBeInTheDocument();
    expect(screen.queryByTestId('dosing-note')).not.toBeInTheDocument();
  });
});
