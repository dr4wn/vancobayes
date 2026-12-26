import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { api } from './api/client';
import Site from './Site';
import { THEME_KEY } from './hooks/useTheme';
import { forecastFixture, fx, mockApi, withOverrides } from './test/fixtures';

afterEach(() => vi.unstubAllGlobals());

// banner and theme toggle live in site layout since the calculator moved to /app
function renderSite() {
  window.history.replaceState(null, '', '/app');
  return render(<Site />);
}

async function loadSample(user: ReturnType<typeof userEvent.setup>, id: string) {
  await user.click(screen.getAllByRole('button', { name: /load sample patient/i })[0]!);
  const label = fx.samples.find((s) => s.id === id)!.label;
  const item = await screen.findByRole('menuitem', { name: (name) => name.includes(label) });
  await user.click(item);
}

describe('App', () => {
  it('[REQ-073][REQ-070] prefilling cancels a pending forecast and base edits discard selections', async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    await loadSample(user, 'stable');
    await user.click((await screen.findAllByRole('checkbox', { name: /^Compare / }))[0]!);
    let finish!: (value: typeof fx.estimate) => void;
    const estimate = vi.spyOn(api, 'estimate').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    try {
      await user.click(screen.getByRole('button', { name: 'Compare scenarios' }));
      await user.click(screen.getAllByRole('button', { name: /^Forecast this regimen/ })[0]!);
      expect(screen.getByLabelText('First proposed dose (local)')).toHaveFocus();
      expect(screen.getByRole('button', { name: 'Compare scenarios' })).toBeEnabled();
      expect(estimate).toHaveBeenCalledTimes(1);
      finish(withOverrides(fx.estimate, { forecast: forecastFixture }));
      await user.click(screen.getByRole('button', { name: 'View comparison' }));
      expect(screen.queryByTestId('forecast-exposure')).toBeNull();
      const age = screen.getByLabelText(/^age/i);
      await user.clear(age);
      expect(screen.queryByRole('button', { name: 'View comparison' })).toBeNull();
      await user.type(age, '58');
      expect(screen.queryByRole('button', { name: 'View comparison' })).toBeNull();
      expect(screen.queryByTestId('forecast-exposure')).toBeNull();
    } finally {
      estimate.mockRestore();
    }
  });

  it('[REQ-001] shows the disclaimer banner on the main view and in the model drawer', async () => {
    mockApi();
    const user = userEvent.setup();
    renderSite();
    expect(screen.getByText('Educational demo. Not for clinical use.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: /model info/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Educational demo. Not for clinical use.')).toBeInTheDocument();
  });

  it('[REQ-029] covariate form and editable dose and level tables support add, edit, remove and repeat', async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    for (const label of [/^age/i, /^sex/i, /^weight/i, /^height/i, /serum creatinine/i, /scr measured at/i, /crcl weight basis/i]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    // weight basis defaults to actual and is flagged as an unverified assumption
    const basis = screen.getByLabelText(/crcl weight basis/i);
    expect(basis).toHaveValue('actual');
    expect(document.getElementById(basis.getAttribute('aria-describedby')!)).toHaveTextContent(/assumption/);
    // dialysis is an explicit choice with nothing preselected
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(2);
    radios.forEach((r) => expect(r).not.toBeChecked());

    await user.type(screen.getByLabelText('Dose 1 start time'), '2026-12-10T08:00');
    await user.type(screen.getByLabelText('Dose 1 amount in mg'), '1000');
    await user.click(screen.getByRole('button', { name: /add dose/i }));
    expect(screen.getByLabelText('Dose 2 amount in mg')).toHaveValue(null);
    await user.click(screen.getByRole('button', { name: 'Remove dose 2' }));
    expect(screen.queryByLabelText('Dose 2 amount in mg')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /repeat last dose/i }));
    expect(screen.getByLabelText('Dose 2 amount in mg')).toHaveValue(1000);
    expect(screen.getByLabelText('Dose 2 start time')).toHaveValue('2026-12-10T20:00');
    await user.click(screen.getByRole('button', { name: /repeat last dose/i }));
    expect(screen.getByLabelText('Dose 3 start time')).toHaveValue('2026-12-11T08:00');

    await user.click(screen.getByRole('button', { name: /add level/i }));
    const conc = screen.getByLabelText('Level 1 concentration in mg/L');
    await user.type(conc, '12.5');
    expect(conc).toHaveValue(12.5);
    await user.click(screen.getByRole('button', { name: 'Remove level 1' }));
    expect(screen.queryByLabelText('Level 1 concentration in mg/L')).not.toBeInTheDocument();
  });

  it('[REQ-036][REQ-028] sample loader offers ten cases, populates all inputs and runs the estimate', async () => {
    const calls = mockApi();
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getAllByRole('button', { name: /load sample patient/i })[0]!);
    expect(await screen.findAllByRole('menuitem')).toHaveLength(10);
    for (const name of ['Standard', 'Special populations', 'Dosing scenarios']) {
      expect(screen.getByRole('group', { name })).toBeVisible();
    }
    await user.keyboard('{Escape}');

    await loadSample(user, 'stable');
    const s = fx.samples.find((x) => x.id === 'stable')!.request;
    expect(screen.getByLabelText(/^age/i)).toHaveValue(s.patient.age_years);
    expect(screen.getByLabelText(/^sex/i)).toHaveValue(s.patient.sex);
    expect(screen.getByLabelText(/^weight/i)).toHaveValue(s.patient.weight_kg);
    expect(screen.getByLabelText(/^height/i)).toHaveValue(s.patient.height_cm);
    expect(screen.getByLabelText(/serum creatinine/i)).toHaveValue(s.patient.scr_mg_dl);
    expect(screen.getByLabelText(/scr measured at/i)).not.toHaveValue('');
    expect(screen.getByRole('radio', { name: s.patient.on_hemodialysis ? 'Yes' : 'No' })).toBeChecked();
    s.doses.forEach((d, i) => expect(screen.getByLabelText(`Dose ${i + 1} amount in mg`)).toHaveValue(d.dose_mg));
    s.levels!.forEach((l, i) => expect(screen.getByLabelText(`Level ${i + 1} concentration in mg/L`)).toHaveValue(l.concentration_mg_l));

    expect(await screen.findByTestId('metric-auc')).toBeInTheDocument();
    const sent = calls.find((c) => c.url.endsWith('/api/estimate'))!.body as typeof s;
    expect(sent.doses).toHaveLength(s.doses.length);
    // round trip through datetime-local keeps the instant
    expect(Date.parse(sent.doses[0]!.start_time)).toBe(Date.parse(s.doses[0]!.start_time));
    expect(screen.queryByTestId('outdated')).not.toBeInTheDocument();
  });

  it('[REQ-067] requests V1 sensitivity on demand and retries a failed comparison', async () => {
    const calls = mockApi();
    const user = userEvent.setup();
    render(<App />);
    expect(screen.queryByRole('button', { name: 'Compare V1 assumptions' })).toBeNull();
    await loadSample(user, 'stable');
    const compare = await screen.findByRole('button', { name: 'Compare V1 assumptions' });
    const estimates = calls.filter((call) => call.url.endsWith('/api/estimate'));
    expect(estimates).toHaveLength(1);
    const original = estimates[0]!.body as typeof fx.samples[number]['request'];
    const response = { ...fx.estimate, v1_sensitivity: {
      baseline_v1_l: 58.4, alternative_v1_l: 55.9, baseline_auc24: 580, alternative_auc24: 584,
    } };
    const estimate = vi.spyOn(api, 'estimate').mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response);
    try {
      await user.click(compare);
      expect(await screen.findByRole('alert')).toHaveTextContent('comparison is unavailable');
      await user.click(compare);
      const panel = screen.getByRole('region', { name: 'V1 sensitivity' });
      expect(await within(panel).findByRole('status')).toHaveTextContent('+4.0 mg·h/L from baseline');
      expect(panel).toHaveTextContent('Both V1 values are unverified');
      expect(estimate).toHaveBeenLastCalledWith({ ...original, options: { ...original.options, include_v1_sensitivity: true } });
      await user.clear(screen.getByLabelText(/^age/i));
      expect(screen.queryByRole('region', { name: 'V1 sensitivity' })).toBeNull();
    } finally {
      estimate.mockRestore();
    }
  });

  it('[REQ-067] discards a pending comparison when the inputs change', async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    await loadSample(user, 'stable');
    const compare = await screen.findByRole('button', { name: 'Compare V1 assumptions' });
    let finish!: (value: typeof fx.estimate) => void;
    const estimate = vi.spyOn(api, 'estimate').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    try {
      await user.click(compare);
      expect(compare).toBeDisabled();
      await user.clear(screen.getByLabelText(/^age/i));
      await user.type(screen.getByLabelText(/^age/i), '70');
      await user.click(screen.getByRole('button', { name: /^estimate$/i }));
      expect(await screen.findByRole('button', { name: 'Compare V1 assumptions' })).toBeEnabled();
      finish(fx.estimate);
      await waitFor(() => expect(screen.queryByText(/comparison is unavailable/i)).toBeNull());
      expect(screen.getByRole('button', { name: 'Compare V1 assumptions' })).toBeEnabled();
    } finally {
      estimate.mockRestore();
    }
  });

  it('[REQ-070] discards a pending forecast when base inputs change and resets it after re-estimation', async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    await loadSample(user, 'stable');
    expect(await screen.findByTestId('forecast-panel')).toBeInTheDocument();
    let finish!: (value: typeof fx.estimate) => void;
    const estimate = vi.spyOn(api, 'estimate').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    try {
      await user.click(screen.getByRole('button', { name: 'Compare scenarios' }));
      expect(screen.getByRole('button', { name: 'Comparing scenarios…' })).toBeDisabled();
      const age = screen.getByLabelText(/^age/i);
      await user.clear(age);
      await user.type(age, '70');
      expect(screen.queryByTestId('forecast-panel')).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /^estimate$/i }));
      expect(await screen.findByTestId('forecast-panel')).toBeInTheDocument();
      finish(withOverrides(fx.estimate, { forecast: forecastFixture }));
      await waitFor(() => expect(screen.queryByTestId('forecast-exposure')).not.toBeInTheDocument());
      expect(screen.getByRole('button', { name: 'Compare scenarios' })).toBeEnabled();
    } finally {
      estimate.mockRestore();
    }
  });

  it('[REQ-045] shows the inputs-changed notice after an edit and clears it on re-estimate', async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    await loadSample(user, 'stable');
    expect(await screen.findByTestId('metric-auc')).toBeInTheDocument();
    expect(screen.queryByTestId('outdated')).not.toBeInTheDocument();
    const age = screen.getByLabelText(/^age/i);
    await user.clear(age);
    await user.type(age, '70');
    expect(await screen.findByTestId('outdated')).toHaveTextContent(/inputs changed/i);
    await user.click(screen.getByRole('button', { name: /^estimate$/i }));
    await waitFor(() => expect(screen.queryByTestId('outdated')).not.toBeInTheDocument());
  });

  it('[REQ-034][REQ-003] maps 422 detail.loc to the offending input inline and lists it in a summary', async () => {
    mockApi(() => ({
      status: 422,
      json: {
        detail: [
          { loc: ['body', 'doses', 1, 'dose_mg'], msg: 'Doses are in milligrams; 1.5 looks like grams.', type: 'value_error' },
          { loc: ['body', 'patient', 'weight_kg'], msg: 'Input should be less than or equal to 250', type: 'less_than_equal' },
        ],
      },
    }));
    const user = userEvent.setup();
    render(<App />);
    await loadSample(user, 'stable');
    const dose = screen.getByLabelText('Dose 2 amount in mg');
    await waitFor(() => expect(dose).toHaveAttribute('aria-invalid', 'true'));
    const describedBy = dose.getAttribute('aria-describedby')!;
    expect(document.getElementById(describedBy)).toHaveTextContent(/looks like grams/);
    const weight = screen.getByLabelText(/^weight/i);
    expect(weight).toHaveAttribute('aria-invalid', 'true');
    expect(document.getElementById(weight.getAttribute('aria-describedby')!)).toHaveTextContent(/less than or equal to 250/);
    const summary = screen.getByTestId('error-summary');
    expect(summary).toHaveTextContent('2 inputs need attention');
    expect(summary).toHaveTextContent(/Dose 2 amount/);
    await user.click(within(summary).getByRole('link', { name: /Weight/ }));
    expect(weight).toHaveFocus();
  });

  it('[REQ-034] flags missing required inputs, including the dialysis choice, without calling the API', async () => {
    const calls = mockApi();
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Estimate' }));
    expect(screen.getByTestId('error-summary')).toHaveTextContent(/On hemodialysis: Required/);
    expect(screen.getByRole('group', { name: /on hemodialysis/i })).toHaveAttribute('aria-invalid', 'true');
    expect(calls.some((c) => c.url.endsWith('/api/estimate'))).toBe(false);
  });

  it('[REQ-034][REQ-005] renders API warnings with severity text and icon, critical first, and the dialysis status used', async () => {
    // injected: stable fixture has no warnings
    mockApi(() => ({
      json: withOverrides(fx.estimate, {
        warnings: [
          { code: 'prior_only', severity: 'info', message: 'No levels supplied.', field: null },
          { code: 'level_during_infusion', severity: 'critical', message: 'Level 1 drawn during infusion.', field: 'levels.0.time' },
          { code: 'stale_scr', severity: 'warning', message: 'SCr is stale.', field: 'patient.scr_measured_at' },
        ],
      }),
    }));
    const user = userEvent.setup();
    render(<App />);
    await loadSample(user, 'stable');
    const list = await screen.findByRole('region', { name: 'Warnings' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((i) => i.dataset.severity)).toEqual(['critical', 'warning', 'info']);
    expect(items[0]).toHaveTextContent('Critical: Level 1 drawn during infusion.');
    expect(items[1]).toHaveTextContent('Warning: SCr is stale.');
    expect(items[0]!.querySelector('svg')).not.toBeNull();
    expect(screen.getByTestId('dialysis-status')).toHaveTextContent('Hemodialysis: no');
  });

  it('[REQ-035] theme toggle switches the dark class and persists to localStorage', async () => {
    mockApi();
    const user = userEvent.setup();
    const { unmount } = renderSite();
    expect(document.documentElement).not.toHaveClass('dark');
    await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(document.documentElement).toHaveClass('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    unmount();
    renderSite();
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeInTheDocument();
    expect(document.documentElement).toHaveClass('dark');
  });

  it('[REQ-033][REQ-027] model drawer shows citation, parameter table and UNVERIFIED badges', async () => {
    mockApi();
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: /model info/i }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(fx.model.citation)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: /doi:/ })).toHaveAttribute('href', `https://doi.org/${fx.model.doi}`);
    expect(within(dialog).getByTestId('verification-caveat')).toHaveTextContent(fx.model.verification_caveat!);
    const callout = within(dialog).getByTestId('unverified-callout');
    fx.model.unverified.forEach((k) => expect(callout).toHaveTextContent(k));
    const rowOf = (key: string) => within(dialog).getAllByText(key, { selector: 'code' }).map((e) => e.closest('tr')).find(Boolean)!;
    const unverified = fx.model.parameters.find((p) => !p.verified)!;
    const verified = fx.model.parameters.find((p) => p.verified)!;
    expect(within(rowOf(unverified.key)).getByText('UNVERIFIED')).toBeInTheDocument();
    const verifiedRow = rowOf(verified.key);
    expect(within(verifiedRow).queryByText('UNVERIFIED')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
