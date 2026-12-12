# Decisions log

One line each: decision, rationale.

- D-001 Wrote PLAN.md directly instead of interactive plan mode: user asked for autonomous work; plan mode exit would block on approval.
- D-002 Single working tree with disjoint per-agent file boundaries, no git worktrees: boundaries never overlap, avoids merge overhead.
- D-003 Model parameters live in one JSON (`vancobayes/model_goti2018.json`) read by engine, API and UI drawer: single source of truth, UNVERIFIED flags propagate automatically.
- D-004 API times are ISO 8601 date-times, engine works in hours from first dose: clinicians think in clock times; enables stale-SCr check.
- D-005 One `POST /api/estimate` returns estimates, curve, warnings and regimens together: one round trip, frontend stays simple.
- D-006 Chart "target range" band = average steady-state concentration equivalent to AUC24 400-600 (AUC/24 = 16.7-25 mg/L): AUC has no direct concentration band; Css,avg is the exact equivalent and is labeled as such.
- D-007 Dose inputs below 100 mg rejected with a grams hint: catches the mg-vs-g unit hazard at the trust boundary.
- D-008 Stale SCr = SCr drawn >48 h before the latest dose or level: deterministic (no server clock), matches common practice of daily SCr in unstable patients.
- D-009 Regimen ranking: probability of target attainment (posterior samples with AUC24 in range) desc, then |median AUC - 500| asc: PTA is what the guideline cares about, tie-break centers the target.
- D-010 Infusion duration for recommendations = 1 h per 1000 mg, minimum 1 h, rounded up to 0.5 h: common nursing standard (<=1 g/h) to limit infusion reactions.
- D-011 Practicality limits: single dose <=3000 mg, daily dose <=4500 mg (flagged above 4000), q48h only offered for dialysis or CrCl<30: avoids recommending regimens nobody would give.
- D-012 Test tagging via pytest marker `req` and `[REQ-xxx]` in Vitest/Playwright titles, all emitting JUnit XML: one parser covers three runners.
- D-013 Adult-only model (age 18-100 accepted): Goti cohort is adult; pediatric use is out of intended use.
- D-014 Local git commits only, no remote push: no remote configured, user did not request publishing.
- D-015 Goti 2018 full text paywalled; parameter values verified against 3-4 agreeing secondary papers (see docs/pk_model_spec.md). `verified` in the model JSON means "confirmed by independent secondary sources"; the primary-access caveat is shown in the model drawer: honest about provenance without blocking the demo.
- D-016 CrCl weight basis default = total body weight, selectable, flagged UNVERIFIED: the study's basis could not be confirmed; TBW is the most commonly reported choice in secondary sources.
- D-017 IIV converted with omega^2 = ln(CV^2+1): exact for log-normal; alternative (CV = sqrt(omega^2)) noted in spec.
- D-018 Keep Goti SCr floor (SCr=1.0 if age>=65 and SCr<1.0) and 150 mL/min cap: matches published model; boundary (>= vs >) unverified, >= chosen.
- D-019 HD patients: CrCl computed from entered SCr like others, plus dialysis_check warnings: how the study imputed CrCl in HD is unverified; this is transparent and simple.
- D-020 Loading dose 25 mg/kg ABW for all patients (no HD-specific value): guideline-verified range is 20-35 mg/kg; HD-specific numbers could not be verified.
- D-021 Noiseless MAP recovery test uses near-zero residual variance and >=3 levels: with realistic residual error the prior legitimately pulls MAP off truth, so the 1% check is only meaningful when likelihood dominates.
- D-022 Dropped `extrapolated` regimen flag; added `extrapolation` warning when last level is >96 h older than latest dose: linear model makes dose extrapolation exact, the real extrapolation risk is a stale posterior.
- D-023 `vancobayes/service.py` (engine agent) builds the full EstimateResponse dict; FastAPI layer only validates and serializes: keeps numerical logic testable without HTTP.
- D-024 UI sends datetime-local values as ISO 8601 with the browser's UTC offset; backend treats naive datetimes as UTC: unambiguous instants end to end.
- D-025 UI checks only required-field presence client-side; range limits enforced server-side only: one source of truth for limits (openapi + pydantic).
- D-026 "Inputs changed since this estimate" notice when inputs diverge from the last estimate: results never silently stale.
- D-027 Accent teal (#0f766e light, #2dd4bf dark): AA contrast 5.47:1 / 10.69:1 measured.
- D-028 Ranking refined (supersedes D-009 tie-break): PTA rounded to 0.01 desc, unflagged first, |median AUC - midpoint| asc, longer interval first: equal daily doses tie on AUC, so fewer administrations and no high_trough flag should win (backend found 250 mg q8h outranking 750 mg q24h).
- D-029 mypy targets python 3.12: installed numpy stubs require it; CI and Docker use 3.12.
- D-030 Added `atypical_estimate` warning (any |eta| > 2.5 omega): IWRES alone missed a 5x level error because MAP absorbs it into CL; eta distance catches it (hazard analysis NI finding).
- D-031 Added `input_check` warnings (BMI outside 15-50, maintenance dose >4x off median) and `numerical_issue` warnings; non-finite engine output raises so the API returns 500: closes hazard-analysis gaps for lb/kg, decimal typos, silent optimizer failure, NaN-as-null.
- D-032 Python runtime deps pinned in requirements.lock, applied as pip constraints in Docker, CI, Makefile and SBOM: reproducible builds; SBOM matches what ships.
- D-033 Posterior samples via SIR on an inflated Laplace proposal (scale 1.5, 4 draws per sample, ESS floor 100): validation showed Gaussian Laplace under-covered (85.5%) and biased AUC -6.7% GM due to skewed CL posterior; SIR brings it to 87.5% / -1.5%, matching the exact posterior (88.4%).
