# VancoBayes build plan

Educational demo. Not for clinical use.

## Goal
Local web app: MAP Bayesian estimation of vancomycin PK (Goti 2018 two-compartment model), AUC24 prediction, regimen recommendation, plus mock SaMD design history file.

## Repo layout
```
vancobayes/            python engine (pk solutions, MAP, Laplace, optimizer, crcl)
  model_goti2018.json  single source of truth for model params (written by pk-science)
api/                   FastAPI app + openapi.yaml (contract, written first)
web/                   React + Vite + TS + Tailwind + shadcn-style components, Playwright e2e in web/e2e
validation/            virtual patient simulator, sim-est study, report.md + figures
tests/                 pytest (engine, api, validation)
scripts/traceability.py  REQ -> tests -> status matrix, fails on gaps
docs/pk_model_spec.md  cited model spec
docs/dhf/              intended use, device determination, 62304 class, 14971 hazards, SRS, SOUP, SBOM, traceability
docs/screenshots/      playwright screenshots light/dark
docker-compose.yml     api + web (nginx serving build, proxy /api)
.github/workflows/ci.yml
```

## Contracts (fixed before parallel work)
- `api/openapi.yaml`: HTTP contract shared by backend + frontend.
- `docs/dhf/srs.md`: REQ-001..REQ-0NN; every test carries the REQ ids it verifies.
- Test tagging: pytest `@pytest.mark.req("REQ-001")`; Vitest and Playwright test titles contain `[REQ-001]`.
  All three emit JUnit XML into `reports/`; `scripts/traceability.py` parses them.
- Engine python API (`vancobayes`): see section below; backend only calls these.

### Engine API (python)
```
crcl.ibw_kg(sex, height_cm) -> float
crcl.adjbw_kg(sex, height_cm, weight_kg) -> float
crcl.cockcroft_gault(age, sex, weight_kg, height_cm, scr_mg_dl, weight_basis) -> CrClResult
model.load_model() -> PopModel                       # reads model_goti2018.json
model.typical_params(pop, covariates) -> PKParams    # CL, V1, Q, V2
pk.conc_1cmt(t, doses, CL, V) / pk.conc_2cmt(t, doses, CL, V1, Q, V2)   # analytic superposition
pk.ss_conc_2cmt(t_in_interval, dose, tau, tinf, params)                 # steady state
pk.auc24_ss(dose, tau, CL)
estimation.estimate(pop, covariates, doses, levels, n_samples, seed) -> Posterior  # MAP + Laplace
regimen.optimize(posterior, target, ...) -> list[Recommendation]
regimen.loading_dose(weight_kg, dialysis) -> LoadingDose
service.run_estimate(request_dict) -> response_dict  # glue used by API, matches openapi EstimateResponse
```

## Phases and agents
1. **pk-science** (first): `docs/pk_model_spec.md`, `vancobayes/model_goti2018.json`.
   In parallel, orchestrator writes PLAN, DECISIONS, SRS, openapi.yaml, pyproject; frontend starts against openapi with mocks; regulatory starts intended use + device determination (fetches FDA CDS guidance).
2. **estimation-engine**: `vancobayes/` + `tests/engine/` (ODE cross-check, noiseless recovery).
3. Parallel once engine lands: **backend-api** (`api/`, `tests/api/`), **synthetic-data-and-validation** (`validation/`, `tests/validation/`), **testing-ci** (`scripts/`, `.github/`, reports plumbing), **regulatory-docs** phase 2 (hazard analysis mapped to real code, SOUP, SBOM).
4. Integration (orchestrator): docker compose, Playwright screenshots light/dark, axe scan, traceability 100%.
5. **independent-verifier** (fresh context): hand calcs, 5 param spot checks, 10 adversarial inputs, hazard-mitigation audit -> `VERIFICATION.md`. Fix, re-check.

File boundaries per agent are disjoint, so agents share one working tree (no worktrees needed).

## Verification gates
- analytic vs solve_ivp within 0.1% on randomized regimens
- MAP on noiseless data recovers truth within 1%
- validation/report.md with MPE/RMSE per scenario (prior, 1 level, 2 levels), N>=1000
- all tests pass, traceability 100%
- screenshots light/dark, axe zero serious/critical
- `docker compose up` from clean clone
