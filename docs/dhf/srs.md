# Software Requirements Specification: VancoBayes

Document ID: DHF-SRS-001 · Version 0.6 · Date 2026-12-24 · Status: mock design history file for a portfolio project.
Educational demo. Not for clinical use.

Each requirement has an ID of the form `REQ-NNN`. `scripts/traceability.py` parses the table rows below
(lines starting with `| REQ-`) and links each ID to tests tagged with it. Verification method: T = automated test.

## 1. Safety and labeling

| ID | Requirement | Verification |
|---|---|---|
| REQ-001 | Every UI view displays the banner "Educational demo. Not for clinical use."; every JSON object body from `/api/health`, `/api/model` and `/api/estimate`, including 422 and 500 error bodies, includes a `disclaimer` field with that text. | T |
| REQ-002 | The API rejects (HTTP 422) any input outside the physiological ranges in `api/openapi.yaml` (age 18-100 y, weight 30-250 kg, height 120-230 cm, SCr 0.1-15 mg/dL, dose 100-4000 mg, infusion 0.25-24 h, concentration >0-150 mg/L) with a message naming the field and the allowed range. | T |
| REQ-003 | A dose below 100 mg is rejected with a message stating that doses are in milligrams and the value looks like grams. | T |
| REQ-004 | The API rejects requests with unknown fields, missing required fields, a level drawn before the first dose start, duplicate dose start times, or target_auc_low >= target_auc_high. | T |
| REQ-005 | Hemodialysis status is a required boolean input with no default; the response field `on_hemodialysis` and the results header state the dialysis status used; if `on_hemodialysis` is true and SCr < 2.0 mg/dL, or false and SCr > 6.0 mg/dL, a `dialysis_check` warning is raised. | T |
| REQ-006 | A `stale_scr` warning is raised when the SCr measurement time is more than 48 h before the latest dose or level, or after the latest event by more than 24 h. | T |
| REQ-007 | A `level_during_infusion` warning is raised for any level drawn between the start and end of any infusion. | T |
| REQ-008 | An `outside_population` warning is raised when weight or model CrCl lie outside the studied population range in the model file (ranges that are null in the model file are skipped; the accepted age range 18-100 lies within the studied 17-101, and no SCr range was published). | T |
| REQ-009 | A `poor_fit` warning is raised when any observation's individual weighted residual at the MAP estimate has absolute value > 3, prompting a check of sample time, dose record and units. | T |
| REQ-010 | A `prior_only` info warning is raised when no levels are supplied, and `method` is `prior`. | T |

## 2. Renal function and dosing weight

| ID | Requirement | Verification |
|---|---|---|
| REQ-011 | Ideal body weight uses Devine (male 50 kg, female 45.5 kg, plus 2.3 kg per inch over 60 in; floored at 0 inches over); adjusted body weight = IBW + 0.4 x (TBW - IBW), and equals TBW when TBW < IBW; the ideal-weight basis uses min(IBW, TBW). | T |
| REQ-012 | Creatinine clearance uses Cockcroft-Gault ((140 - age) x weight / (72 x SCr), x 0.85 if female) with selectable weight basis (actual, ideal, adjusted; default actual); the model-input CrCl applies the spec rules (SCr floored at 1.0 mg/dL when age >= 65, result capped at 150 mL/min) and a `crcl_capped` info warning is raised when the floor or cap changes the value. | T |

## 3. Pharmacokinetic engine

| ID | Requirement | Verification |
|---|---|---|
| REQ-013 | One-compartment multiple-dose zero-order infusion concentrations are computed analytically by superposition and agree with numerical ODE integration within 0.1% relative error (where concentration > 0.01 mg/L). | T |
| REQ-014 | Two-compartment multiple-dose zero-order infusion concentrations are computed analytically by superposition and agree with numerical ODE integration (scipy solve_ivp) within 0.1% across randomized regimens. | T |
| REQ-015 | Steady-state concentrations use the closed-form geometric series and agree with long-run multiple-dose simulation within 0.1%; steady-state AUC24 equals daily dose / CL. | T |
| REQ-016 | Population typical parameters (CL, V1, Q, V2) are computed from covariates exactly per the model file `vancobayes/model_goti2018.json`, which is the only source of parameter values. | T |
| REQ-017 | MAP estimation minimizes the negative log posterior with log-normal priors (etas ~ N(0, omega^2)) and combined proportional + additive residual error. | T |
| REQ-018 | On noiseless synthetic data with residual error variance set near zero (so the likelihood dominates the prior) and >=3 informative levels, MAP recovers the true individual CL, V1 and V2 within 1%. | T |
| REQ-019 | Posterior uncertainty starts from the Laplace approximation (inverse Hessian of the negative log posterior at the mode), used as an inflated proposal for sampling-importance-resampling against the exact posterior; reported 90% intervals come from the resampled draws and match exact-posterior quantiles within 3% on a skewed test case. If the effective sample size is < 100, Laplace draws are used and a `numerical_issue` warning is raised. | T |
| REQ-020 | With no levels, predictions use the prior (eta = 0 for the point estimate, omega for uncertainty). | T |
| REQ-021 | Results report, for the current regimen, steady-state AUC24 (median and 90% interval), peak, trough and probability of target attainment, and individual CL, V1, Q, V2, Vss and terminal half-life with 90% intervals. | T |

## 4. Recommendations

| ID | Requirement | Verification |
|---|---|---|
| REQ-022 | The optimizer evaluates doses from 250 to 3000 mg in 250 mg steps at intervals q8h, q12h, q24h and q48h; for each it reports predicted AUC24 (median, 90% interval), steady-state peak and trough, and probability of AUC24/MIC within target from posterior samples. | T |
| REQ-023 | Recommendations exclude daily doses > 4500 mg, offer q48h only when on hemodialysis or model CrCl < 30 mL/min, flag daily dose > 4000 mg (`high_daily_dose`) and steady-state trough > 20 mg/L (`high_trough`), and are sorted by PTA (rounded to 0.01) desc, then unflagged before flagged, then closeness of median AUC24 to the target midpoint, then longer interval (fewer administrations). At most 12 are returned. | T |
| REQ-024 | Infusion duration for recommended doses is 1 h per 1000 mg (minimum 1 h), rounded up to 0.5 h. | T |
| REQ-025 | A loading dose is suggested at 25 mg/kg actual body weight (within the guideline's 20-35 mg/kg range), rounded to the nearest 250 mg, capped at 3000 mg, with the rationale citing the 2020 consensus guideline. | T |

## 5. API

| ID | Requirement | Verification |
|---|---|---|
| REQ-026 | The service implements `api/openapi.yaml`: endpoints `/api/health`, `/api/model`, `/api/samples`, `/api/estimate`, with responses validating against the contract schemas. | T |
| REQ-027 | `/api/model` returns the citation, parameter table, IIV, residual error, studied population and the list of UNVERIFIED parameter keys from the model file. | T |
| REQ-028 | `/api/samples` returns ten synthetic cases (stable renal function, AKI, intermittent hemodialysis, obesity, low SCr in an older adult, augmented renal clearance, chronic kidney disease, no measured levels, delayed dose, paired peak and trough) that each produce a valid estimate. | T |

## 6. User interface

| ID | Requirement | Verification |
|---|---|---|
| REQ-029 | The input panel provides patient covariates, an editable dosing history table (add/remove/edit rows) and an editable measured levels table. | T |
| REQ-030 | The results panel shows a concentration-time chart with posterior median, 90% band, observed levels as points, prior prediction as a dashed line, and the target band shaded. | T |
| REQ-031 | Metric cards show AUC24, CL, Vd (V1), half-life and CrCl with units, using tabular numerals. | T |
| REQ-032 | The regimen table is sortable by predicted AUC24 and by PTA. | T |
| REQ-033 | A model-info drawer shows the citation, parameter table and highlights any UNVERIFIED parameter. | T |
| REQ-034 | Warnings returned by the API are displayed with severity styling; validation errors are shown next to the offending input. | T |
| REQ-035 | Light and dark themes are available and the choice persists across reloads. | T |
| REQ-036 | "Load sample patient" groups the ten synthetic cases by scenario and populates all inputs. | T |
| REQ-037 | All main views have zero serious or critical axe-core violations in light and dark mode, and all controls are keyboard operable. | T |

## 7. Validation

| ID | Requirement | Verification |
|---|---|---|
| REQ-038 | The virtual patient simulator samples covariates and individual parameters from the population model (sample mean of log CL within 3 standard errors of the typical value) and adds residual error per the model. | T |
| REQ-040 | An `extrapolation` warning is raised when the most recent level was drawn more than 96 h before the latest dose, because the posterior may no longer reflect current renal function; the chart marks the region after the last observation as extrapolation. | T |
| REQ-041 | A `low_concentration` info warning is raised for any level below 2 mg/L (below typical assay lower limit of quantification). | T |
| REQ-042 | An `atypical_estimate` warning is raised when any individual random effect at the MAP estimate exceeds 2.5 SD of its population distribution, prompting verification of level units, sample and dose times and dialysis status. | T |
| REQ-043 | An `input_check` warning is raised when BMI is outside 15-50 kg/m2 (possible lb/kg or height error) or when a maintenance dose differs from the median maintenance dose by more than 4x (possible typo); a first dose followed by >=2 others is treated as a possible loading dose and not checked. | T |
| REQ-044 | Numerical problems (optimizer non-convergence, estimate at the search bound, regularized or fallback posterior curvature, collapsed importance resampling) raise a `numerical_issue` warning; when the estimate is at the search bound or resampling collapsed, a critical `numerical_issue` is raised and regimen recommendations are withheld; non-finite values in a response cause HTTP 500 instead of being serialized, and non-finite JSON inputs are rejected with 422. | T |
| REQ-045 | When inputs are edited after an estimate, the UI shows an "inputs changed" notice until the estimate is re-run. | T |
| REQ-046 | An `input_check` warning is raised when consecutive dose starts are less than 4 h apart, and a critical `input_check` when a dose starts while the previous one is still infusing (any gap), flagging duplicate or mis-timed entries; warning fields use the request's dose index. | T |
| REQ-047 | A `target_unreachable` warning is raised when no candidate regimen reaches the AUC target with probability >= 25%. | T |
| REQ-048 | Request bodies over 1 MB are rejected with 413 by both nginx and the API (including chunked bodies); nginx rate-limits `/api/estimate` and answers excess requests with 429 JSON carrying the disclaimer. | T |
| REQ-049 | The worst-case valid `/api/estimate` request (60 doses, 10 levels, n_samples 5000) completes in <= 2 s CPU on a single core. | T |
| REQ-050 | At a 390 px viewport the UI has no page-level horizontal overflow, all regimen table columns are reachable (scroll within the table), and axe reports no serious or critical violations. | T |
| REQ-051 | A public landing page at `/` states the tool's purpose, method, validation results and limitations, links to the calculator, and shows the disclaimer banner. Amended by D-061 (account sign-up link removed). | T |
| REQ-052 | The calculator is served at `/app`; every page shares a header with navigation (landing, calculator, contact) and the disclaimer banner; unknown routes show a not-found page; each route sets a distinct document title. Amended by D-061 (sign-in and home links removed). | T |
| REQ-053 | A contact page form (name, email, message) validates input on client and server, stores accepted messages (at most 180 days, newest 5000 kept), silently drops honeypot-filled submissions, is rate-limited, warns not to include patient information, and never renders submitted text as HTML. | T |
| REQ-058 | Contact form submissions are throttled per client IP in the API and per IP in nginx; the client IP cannot be spoofed with forwarded headers (`X-Real-IP` is trusted only from a configured proxy). Amended by D-061 (was: login throttling per account identifier and IP). | T |
| REQ-059 | The contact endpoint rejects cross-site requests (Origin and Fetch-Metadata checks, required custom header) and the API answers no CORS preflight. Amended by D-061 (was: auth and contact endpoints, SameSite cookie). | T |
| REQ-063 | Responses carry security headers (CSP without inline script, frame-ancestors 'none', nosniff, Referrer-Policy, Permissions-Policy); contact responses are not cacheable. Amended by D-061 (was: auth responses). | T |
| REQ-065 | When a peak and a trough were drawn after the same dose of the current regimen at steady state, the response field `two_level_auc` gives the steady-state AUC24 from the two-level log-linear (Sawchuk-Zaske) equations with the Pai et al. 2014 infusion trapezoid, with kel, extrapolated Cmax and Cmin and its relative difference from the Bayesian AUC24 median; otherwise every number is null and `reason` states which condition failed (fewer than two levels after one dose, level within 1 h of the end of infusion, trough beyond one interval, levels < 4 h apart, peak not above trough, < 90% of steady state on a regular regimen, levels not on the current regimen). The results view shows it in one line beside the Bayesian AUC. The same output comes from the HTTP API and the in-browser engine. | T |
| REQ-066 | An `auc_method_disagreement` warning is raised when the two-level log-linear AUC24 differs from the Bayesian AUC24 median by more than 30% in either direction (D-063). | T |
| REQ-067 | When `options.include_v1_sensitivity` is true, `/api/estimate` returns `v1_sensitivity` with the baseline and alternative population V1 values and median steady-state AUC24 for the current regimen, recomputed from the same request and seed; the baseline AUC matches `current_regimen.auc24_ss.median`, and the field is absent by default. HTTP and in-browser engines return the same output. After an estimate, the results view can request the comparison on demand, labels both V1 values UNVERIFIED, and discards a pending or displayed comparison when inputs change. | T |
| REQ-068 | The simulation-estimation study includes at least 1000 paired virtual patients whose two-level concentrations are simulated with population V1 = 55.9 L and estimated with the deployed V1 = 58.4 L, holding covariates, doses, sampling times, individual random effects and residual draws fixed. `validation/report.md` reports AUC24 MPE, RMSE and 90% interval coverage for the correctly specified and misspecified arms and states that the comparison does not determine which V1 value is correct. | T |
| REQ-069 | Every successful estimate includes `provenance` with the application version, full build git SHA (or explicit `unknown` when revision metadata was not supplied), SHA-256 of the model JSON as UTF-8 text with newlines normalized to LF, SHA-256 of compact key-sorted JSON for the validated request after defaults and UTC normalization, and the sampling seed. The HTTP and in-browser engines return the same record, and the results view displays every value in full. | T |
| REQ-070 | Given an explicit forecast start at or after the recorded dose ends, levels and SCr time, `/api/estimate` can compare no additional doses with a user-entered future intermittent regimen over 24 and 48 hours without reading the system clock. Both scenarios reuse the same fitted posterior, sampling seed and recorded dose history and return posterior median and 90% intervals for concentration and interval AUC. Proposed dose, first-dose time, interval, infusion duration and count are validated; a proposal cannot precede the forecast start or use an infusion longer than its interval. The forecast is omitted for a degenerate fit. The results view labels the comparison as an educational what-if projection rather than a dose-now or wait directive, marks recorded and proposed dose infusions, draws both scenarios and their uncertainty bands, and discards pending or displayed forecasts when estimate or forecast inputs change. Requests that omit `forecast` keep the prior response shape; HTTP and in-browser engines return equivalent forecast output. | T |
| REQ-071 | After a successful estimate, the results view offers a printable dosing note built only from the accepted request and response. It includes all patient covariates, recorded doses, measured levels, method and target assumptions, key estimates, every returned warning, the model citation, full estimate provenance and the disclaimer in both the body and a visible watermark; a completed what-if forecast is included when present and is labelled non-directive. The note has no system-clock timestamp. The print payload is absent and printing is disabled while base inputs are stale, an estimate has failed or is pending, or a forecast comparison is pending. Print media hides the application chrome, uses a monochrome A4 layout, and the bundled stable sample fits on one page. | T |
| REQ-072 | Teaching mode at `/learn` presents three synthetic single-field errors (second draw three hours early, second level doubled, wrong dialysis flag at SCr 3 mg/dL). Learners choose a field before revealing feedback and an explanation. Compare entered and corrected steady-state AUC24 medians, 90% intervals and warnings using the estimate client. Changing cases clears the answer and ignores late results. Failed comparisons offer retry without showing partial results. Calculator samples remain unchanged. | T |
| REQ-039 | A simulation-estimation study on >= 1000 virtual patients reports MPE and RMSE of estimated vs true AUC24 for prior-only, 1-level and 2-level scenarios in `validation/report.md`. | T |

## Retired requirements

User accounts were removed in D-061. These IDs stay reserved and are not reused. They are listed as bullets, not table rows, so `scripts/traceability.py` does not count them. The code and tests that verified them are in git history at commit 9c0c34b.

- REQ-054 (retired by D-061): Users can create an account with email and password; passwords are 15-256 characters, rejected if on a common-password blocklist or containing the email local part, and stored only as Argon2id hashes.
- REQ-055 (retired by D-061): Signup, resend-verification and forgot-password responses are identical whether or not the email is registered; login failures return one generic message, and login timing does not depend on whether the account exists.
- REQ-056 (retired by D-061): A new account must verify its email with a single-use token (24 h expiry, stored hashed) before it can sign in; email links use a configured public base URL, never the request Host header.
- REQ-057 (retired by D-061): Sessions use an opaque random token in an HttpOnly, Secure, SameSite cookie, stored server-side only as a hash, issued fresh at login, with idle and absolute expiry; logout revokes the session server-side.
- REQ-060 (retired by D-061): Password reset uses a single-use token (30 min expiry, stored hashed); a successful reset revokes all of the account's sessions.
- REQ-061 (retired by D-061): Signed-in users have a home page at `/home` with account status and quick links; protected pages send anonymous users to `/login` and return them afterwards only to same-origin paths.
- REQ-062 (retired by D-061): Signed-in users can change their password (current password required, other sessions revoked), sign out of other sessions, and delete their account (password required).
- REQ-064 (retired by D-061): Passwords, tokens and session identifiers are never logged or returned in API responses (the opt-in development mail transport excepted); sign-up, sign-in, sign-out, reset and deletion events are recorded in an audit log.
