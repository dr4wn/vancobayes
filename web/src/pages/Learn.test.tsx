import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { api, type EstimateResponse } from '@/api/client';
import { teachingCases } from '@/lib/teaching';
import { fx, mockApi } from '@/test/fixtures';
import Learn from './Learn';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('[REQ-072] changes exactly one field per exercise and leaves the calculator sample intact', () => {
  const base = structuredClone(fx.samples.find(s => s.id === 'stable')!.request);
  const before = structuredClone(base);
  const cases = teachingCases(base);
  const renal = { ...before, patient: { ...before.patient, scr_mg_dl: 3 } };
  const earlier = structuredClone(before);
  earlier.levels![1]!.time = '2026-03-04T07:30:00.000Z';
  const doubled = structuredClone(before);
  doubled.levels![1]!.concentration_mg_l = 54.6;
  expect(cases.map(({ source, entered, answer }) => [source, entered, answer])).toEqual([
    [before, earlier, 0],
    [renal, { ...renal, patient: { ...renal.patient, on_hemodialysis: true } }, 2],
    [before, doubled, 1],
  ]);
  expect(base).toEqual(before);
});

it('[REQ-072] gates the reveal, resets answers and ignores a late comparison', async () => {
  mockApi();
  let finish!: (r: EstimateResponse) => void;
  const estimate = vi.spyOn(api, 'estimate').mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const user = userEvent.setup();
  render(<Learn />);
  const reveal = await screen.findByText('Reveal answer');
  expect(reveal).toBeDisabled();
  expect(estimate).not.toHaveBeenCalled();
  await user.click(screen.getByLabelText('Hemodialysis'));
  await user.click(reveal);
  expect(screen.getByText(/Check again/)).toHaveTextContent('Level 2 draw time');
  await user.click(screen.getByText('Case 2'));
  await act(async () => finish(fx.estimate));
  expect(screen.queryByText('Corrected entry')).toBeNull();
  expect(screen.getByText('Reveal answer')).toBeDisabled();
});

it('[REQ-072] retries failed loads and comparisons without showing a partial result', async () => {
  mockApi();
  vi.spyOn(api, 'samples').mockRejectedValueOnce(new Error());
  vi.spyOn(api, 'estimate').mockRejectedValueOnce(new Error());
  const user = userEvent.setup();
  render(<Learn />);
  await user.click(await screen.findByText('Retry'));
  await user.click(await screen.findByLabelText('Level 2 draw time (UTC)'));
  await user.click(screen.getByText('Reveal answer'));
  const retry = await screen.findByText('Retry comparison');
  expect(screen.queryByText('As entered')).toBeNull();
  await user.click(retry);
  expect(await screen.findByText('Corrected entry')).toBeVisible();
});
