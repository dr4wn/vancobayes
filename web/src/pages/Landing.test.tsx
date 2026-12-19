import { render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import Landing from './Landing';
import { EVIDENCE_ROWS, STRESS, STUDY_N, signed } from './landing/evidence';

// vitest runs from web/
const report = readFileSync(resolve(process.cwd(), '../validation/report.md'), 'utf8');

// first markdown table row starting with scenario label, after given heading
function row(label: string, after = '') {
  const from = after ? report.indexOf(after) : 0;
  expect(from, `heading ${after}`).toBeGreaterThanOrEqual(0);
  const line = report
    .slice(from)
    .split('\n')
    .find((l) => l.startsWith(`| ${label} |`));
  expect(line, `row ${label}`).toBeDefined();
  // cells: scenario, N, MPE [CI], RMSE [CI], median APE, within 15, within 20, coverage, ...
  return line!.split('|').slice(1, -1).map((c) => c.trim());
}

describe('Landing', () => {
  it('[REQ-051] numbers match validation/report.md', () => {
    expect(report).toContain(`N = ${STUDY_N} virtual patients`);
    for (const r of EVIDENCE_ROWS) {
      const c = row(r.scenario, '## Main results: AUC24 (posterior median)');
      expect(Number(c[1])).toBe(STUDY_N);
      expect(parseFloat(c[2]!)).toBe(r.mpe);
      expect(parseFloat(c[3]!)).toBe(r.rmse);
      expect(parseFloat(c[6]!)).toBe(r.within20);
      expect(parseFloat(c[7]!)).toBe(r.coverage);
    }
    const late = row(STRESS.late.scenario, '## Stress scenarios');
    expect(parseFloat(late[2]!)).toBe(STRESS.late.mpe);
    expect(parseFloat(late[7]!)).toBe(STRESS.late.coverage);
    expect(parseFloat(row(STRESS.hdAsNonHd.scenario, '## Stress scenarios')[2]!)).toBe(STRESS.hdAsNonHd.mpe);
  });

  it('[REQ-051] states purpose, method, validation and limitations with one h1 and ordered headings', () => {
    render(<Landing />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/vancomycin AUC24/);
    const levels = screen.getAllByRole('heading').map((h) => Number(h.tagName[1]));
    levels.forEach((l, i) => i && expect(l - levels[i - 1]!, `heading ${i} skips a level`).toBeLessThanOrEqual(1));
    for (const name of ['Who it is for', 'How it works', 'What you get', /simulation study/, 'What it cannot do', 'Questions']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
    expect(screen.getByRole('region', { name: 'How it works' })).toHaveAttribute('id', 'how');
    expect(screen.getByRole('region', { name: /simulation study/ })).toHaveAttribute('id', 'evidence');
    expect(screen.getByText(/Not a medical device; not cleared, approved or clinically validated/)).toBeInTheDocument();
    expect(screen.getByText(/No clinical validation has been done/)).toBeInTheDocument();
  });

  it('[REQ-051] links to the calculator, contact and evidence, and offers no sign-up', () => {
    render(<Landing />);
    const calc = screen.getAllByRole('link', { name: /open the calculator/i });
    expect(calc.length).toBeGreaterThanOrEqual(2);
    calc.forEach((a) => expect(a).toHaveAttribute('href', '/app'));
    expect(screen.queryByRole('link', { name: /create account|sign up|sign in/i })).toBeNull();
    expect(screen.getByRole('link', { name: 'Contact' })).toHaveAttribute('href', '/contact');
    expect(screen.getByRole('link', { name: 'See how it was validated' })).toHaveAttribute('href', '#evidence');
    const cases = within(screen.getByRole('list', { name: 'Synthetic cases' })).getAllByRole('link');
    expect(cases.map((a) => a.getAttribute('href'))).toEqual(['/app?sample=stable', '/app?sample=aki', '/app?sample=hemodialysis']);
  });

  it('[REQ-051] evidence table shows the report values', () => {
    render(<Landing />);
    const table = screen.getByTestId('evidence-table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Levels used', ...EVIDENCE_ROWS.map((r) => r.label)]);
    const cells = (metric: string) =>
      within(within(table).getByRole('rowheader', { name: metric }).closest('tr')!)
        .getAllByRole('cell')
        .map((c) => c.textContent);
    expect(cells('Mean error (bias)')).toEqual(EVIDENCE_ROWS.map((r) => signed(r.mpe)));
    expect(cells('RMSE')).toEqual(EVIDENCE_ROWS.map((r) => `${r.rmse.toFixed(1)}%`));
    expect(cells('Within ±20% of true')).toEqual(EVIDENCE_ROWS.map((r) => `${r.within20.toFixed(1)}%`));
    expect(cells('True value inside 90% interval')).toEqual(EVIDENCE_ROWS.map((r) => `${r.coverage.toFixed(1)}%`));
    // literal spot check so formatting bugs cannot hide behind shared helpers
    expect(cells('RMSE')).toEqual(['45.8%', '32.7%', '30.7%']);
    expect(screen.getByText(/drawn 60 minutes later than recorded raise bias to \+29\.1% and drop interval coverage to 66\.8%/)).toBeInTheDocument();
    expect(screen.getByText(/shifts bias to −10\.6%/)).toBeInTheDocument();
    expect(screen.getByText(/from about 46% to 33%/)).toBeInTheDocument();
  });

  it('[REQ-051] screenshot has alt text and intrinsic size; FAQ uses disclosures', () => {
    const { container } = render(<Landing />);
    const img = screen.getByTestId('hero-shot-light');
    expect(img).toHaveAttribute('alt', expect.stringMatching(/AUC24 579 mg·h\/L with 90% interval 408–933/));
    expect(img).toHaveAttribute('width', '1440');
    expect(img).toHaveAttribute('height', '980');
    const faq = container.querySelectorAll('#faq details');
    expect(faq).toHaveLength(6);
    faq.forEach((d) => expect(d.querySelector('summary')).not.toBeNull());
  });
});
