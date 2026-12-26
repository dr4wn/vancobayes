# VancoBayes roadmap ideas

Educational demo. Not for clinical use.

Synthesized from four parallel investigations (clinical PK, product/UX, engineering, regulatory/validation),
each grounded in the current code. Effort: S = hours, M = a day or two, L = several days. Citations marked
"verified" were checked on PubMed or fda.gov by the investigating agent. Completed items are marked inline
and linked to their decision record; unmarked items remain proposals.

## Tier 0: defects found during the investigation (done 2026-12-13, D-039 to D-046)

| Item | Evidence | Effort | Files |
|---|---|---|---|
| Worst-case request costs ~7 s CPU (60 doses, 10 levels, 5000 samples); a few concurrent requests stall the single API process | measured: 0.53 s typical, 7.18 s worst case | S | `web/nginx.conf` (rate limit), `api/schemas.py` (lower `n_samples` cap or cap curve draws), `vancobayes/service.py` |
| Body-size limit exists only in nginx; the API alone accepts any size | engineering review | S | `api/app.py` middleware |
| Web test fixtures are stale vs the engine (stable AUC 505 in fixture, 579 live) | engineering review | S | `scripts/gen_fixtures.py` generating `web/src/__fixtures__/` from the API |
| 5 of 28 mutated safety thresholds survive the test suite (dose ratio, dose gap, unreachable target, max doses/levels) | mutation probe | S | boundary tests in `tests/api/test_safety_http.py` |
| Phone width (390 px): header overflows, dose fields clipped, regimen table hides AUC and PTA | Playwright probe | S-M | `Header.tsx`, `InputsPanel.tsx`, `RegimenTable.tsx`, mobile Playwright project with axe |
| CI never builds the Docker images or exercises `nginx.conf` | ci.yml review | M | `.github/workflows/ci.yml` compose smoke job |

## Tier 1: highest value for the effort

1. **Forecast from the actual dose history, plus a what-if projection.** **Done 2026-12-23 (D-067;
   REQ-070).** An on-demand panel uses an explicit forecast start to compare no additional doses with a
   user-entered intermittent regimen over 24 and 48 hours. Both scenarios reuse the fitted posterior and
   recorded dose history and return concentration and interval-AUC medians with 90% intervals. The chart
   marks recorded and proposed dose infusions and distinguishes both scenarios and their bands. The UI labels
   the comparison educational and gives no dose-now or wait directive; forecasts are withheld for a degenerate fit.
2. **Assumption sensitivity panel ("why this result").** **Done 2026-12-22 (D-064; REQ-067).** The results
   view can rerun the current estimate on demand with population V1 = 55.9 L instead of 58.4 L, using the
   same inputs and seed, and shows both median steady-state AUC24 values. This completes the concrete
   alternative encoded in the model file. Omega convention, CrCl weight basis and HD handling remain
   separate follow-ups because they are not represented as alternative parameter values.
3. **Misspecification arms in the validation study.** **V1 arm done 2026-12-23 (D-065; REQ-068).** A paired
   2,000-patient arm simulates population V1 = 55.9 L and estimates with the deployed 58.4 L model, holding
   every other input and random draw fixed. An arm using another published population model remains; its
   parameter table has not been obtained. `validation/run_study.py`, `validation/report.md`.
4. **Two-level log-linear AUC as a second opinion.** **Done 2026-12-20 (D-063).** Sawchuk-Zaske/Pai AUC is
   shown beside the Bayesian AUC for compatible steady-state peak/trough pairs, with a warning at 30%
   disagreement. Implemented in `loglinear.py`, `service.py` and the results UI.
5. **Per-estimate provenance record.** **Done 2026-12-23 (D-066; REQ-069).** Every estimate includes
   the app version, build commit, canonical model-text SHA-256, normalized request SHA-256 and seed; the
   results view exposes the full record. These identifiers reproduce the calculation when used with
   the same locked numerical environment. D-060's cross-platform numerical caveat still applies.
   Implemented in `provenance.py`, `service.py`, `openapi.yaml` and `Results.tsx`.
6. **CI supply-chain hardening.** **Done 2026-12-19 (D-062).** CI runs pip-audit and npm audit; Dependabot
   covers four ecosystems; actions, dev tools and base images are pinned. Implemented in `ci.yml`,
   `.github/dependabot.yml`, `requirements-dev.lock` and the Dockerfiles.
7. **Printable dosing note.** **Done 2026-12-24 (D-068; REQ-071).** The results view builds a
   deterministic note from the accepted request and estimate, plus a completed forecast when present. It prints
   patient inputs, recorded doses and levels, assumptions, key estimates, every warning, model citation and full
   provenance in a monochrome A4 layout with the educational disclaimer repeated as a watermark. Stale and
   pending content has no print payload. The bundled stable case fits one page; long histories paginate instead
   of dropping safety information. Implemented in `DosingNote.tsx` and `@media print` without a PDF dependency.

## Tier 2: strong portfolio additions

8. **Public demo running entirely in the browser (Pyodide).** **Done (D-060).** A module worker runs the shared
   engine and checks under Pyodide, the transport switches at build time, and the Pages build includes a
   session-scoped misuse guard. Runtime assets load from jsDelivr; D-060 records the parity test and trade-offs.
9. **External check on open real-world data.** The MIMIC-IV clinical database demo (open licence, downloaded and
   inspected) has 62 usable vancomycin levels in 25 patients: forecast each next level from prior levels and
   compare bias/precision with published Goti external-validation figures (Duong 2024, Pharmacotherapy,
   doi:10.1002/phar.2941, verified). Feasibility-sized only; label it as such. Effort L. `validation/external/`.
10. **SCr series and AKI warning.** Accept several dated SCr values and warn on a KDIGO-style rise (S). Full
    time-varying CrCl in the engine is L: superposition breaks when CL changes, so `pk.py` and `estimation.py`
    need piecewise integration.
11. **Retired 2026-12-26 (D-070).** Teaching Mode was removed. The calculator retains all ten synthetic patients.
12. **BLQ handling (Beal M3).** Levels below the assay limit enter as censored instead of being warned about.
    Effort S. `estimation.py` objective (`norm.logcdf`), `Level` schema flag.
13. **DHF completion.** Cybersecurity file (FDA premarket cybersecurity guidance, final February 3, 2026,
    verified): threat model, vulnerability management tied to item 6. Software documentation to FDA's June
    2023 device-software guidance: architecture, development and maintenance plans, anomaly list (closes gaps
    in `iec62304_classification.md`). IEC 62366-1 usability file (FDA human factors content guidance final
    May 29, 2026, verified). Problem-resolution log. Effort M each, documents only.

14. **Regimen comparison. Done 2026-12-26 (D-071, REQ-073).** Compare up to three maintenance options
    with the inferred current schedule. The table and interval chart use the configured MIC. Forecast copies
    a row into the what-if form for review. Custom comparison rows and printing the
    selected comparison remain outside this feature.
15. **Regimen probability breakdown. Done 2026-12-26 (D-072, REQ-074).** Show the fractions below,
    within and above the configured AUC24/MIC range for the current schedule and every candidate.
    The comparison shows changes from current. The printable note includes the current breakdown.

## Tier 3: later or only with a clear reason

- Continuous-infusion regimens and exposure-above-target metrics (S each; guideline wording unverified).
- Golden-file tests for the samples, property-based PK invariant tests, schema fuzzing (S-M).
- Release workflow with signed multi-arch images and changelog (M).
- Predetermined change control plan for model updates; EU MDR Rule 11 memo (S-M, documents).
- Additional population models with selection or averaging (L; `model.py` hard-codes Goti's covariate form,
  and other models' parameter tables were not obtained).
- Explicit hemodialysis sessions (L; blocked by time-varying CL and needs a different model).
- SMART on FHIR import (L; changes the intended use and adds hazards).
- Not recommended: pediatrics and CRRT (different models, out of the intended population).

## Suggested sequence

Tier 0 and items 1, 2, 4, 5, 6, 7, 8, 14 and 15 are complete; item 3's V1 arm is complete. Item 3's
external-model arm remains blocked on a sourced parameter table. Item 9 is the next validation-heavy feature.
Items 10 and 12 remain independent work. Raw investigation
notes are not committed; this file is the record.
