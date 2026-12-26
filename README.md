# VancoBayes

**Educational demo. Not for clinical use.**

Bayesian (MAP) estimation of individual vancomycin pharmacokinetics from patient covariates and measured levels,
using the Goti et al. 2018 two-compartment population model. Predicts steady-state AUC24, plots the
concentration-time curve with uncertainty, and ranks candidate regimens by probability of reaching AUC24/MIC
400-600 by default. For the current schedule and each candidate, it shows the fraction of steady-state
draws below, within and above the configured range. An optional educational what-if panel compares no additional doses with a user-entered intermittent
regimen over the next 24 and 48 hours, with concentration and interval-AUC uncertainty. Built as a portfolio
project, with a mock design history file written as if it were Software as a
Medical Device.

![Results, light theme](docs/screenshots/results-stable-light.png)

## Quickstart

Requires Docker with Compose (on a Mac, Docker Desktop; images are multi-arch, so Apple Silicon works).

```bash
docker compose up --build
```

Open http://localhost:8080 and choose **Load sample patient**. There are no user accounts (D-061);
contact form messages are stored in the `vbdata` volume.

### Local development

Requires Python 3.12+ and Node 22. On macOS (Apple Silicon or Intel) with Homebrew:

```bash
brew install python@3.12 node@22
```

Create a virtual environment (Homebrew Python blocks global `pip install`), then install:

```bash
python3.12 -m venv .venv
```

```bash
source .venv/bin/activate
```

```bash
make install
```

The locked Pillow source build requires a C compiler and JPEG and zlib development headers.

Start the API:

```bash
uvicorn api.app:app --port 8000 --no-proxy-headers
```

`--no-proxy-headers` keeps the real client address for the contact form's rate limit. Contact messages go
to `data/vancobayes.db`.

In a second terminal:

```bash
cd web && npm run dev
```

Open http://localhost:5173 (the Vite dev server proxies `/api` to port 8000).

### Static demo (in-browser engine)

The same app can run with no server: the engine and the API's input checks (`api/core.py`) run under
[Pyodide](https://pyodide.org) in a web worker, and the contact form is hidden. A first-load
dialog must be acknowledged. `.github/workflows/pages.yml` builds it for GitHub Pages (D-060).
The demo build bundles model info and synthetic samples from the local Python environment. The browser
downloads the Pyodide runtime when the first estimate runs.

```bash
cd web && PYTHON=../.venv/bin/python VITE_TRANSPORT=pyodide npm run dev
PYTHON=../.venv/bin/python npm run build:demo
PYTHON=../.venv/bin/python npm run test:pyodide  # Pyodide output vs native Python
```

### Checks

```bash
make lint typecheck test
```

With the dev stack running, `make e2e` runs Playwright (screenshots to `docs/screenshots/`, axe scans), then
`make trace` writes `docs/dhf/traceability_matrix.md` and fails if any requirement lacks a passing test.
`make check` runs everything, as CI does (`.github/workflows/ci.yml`).

## What is inside

| Path | Contents |
|---|---|
| `vancobayes/` | Engine: analytic 1- and 2-compartment infusion solutions, MAP estimation with Laplace + SIR posterior, regimen optimizer, Cockcroft-Gault, response assembly |
| `vancobayes/model_goti2018.json` | Single source of truth for model parameters, with verification flags |
| `api/` | FastAPI service: estimation and contact form (SQLite); `api/openapi.yaml` is the contract |
| `web/` | React + Vite + TypeScript + Tailwind site: landing `/`, calculator `/app`, contact, Vitest and Playwright tests |
| `validation/` | Simulation-estimation study (`python -m validation.run_study`), report and figures |
| `docs/pk_model_spec.md` | Cited model specification |
| `docs/dhf/` | Intended use, device determination, IEC 62304 class, ISO 14971 hazard analysis, SRS, SOUP, SBOM, traceability, security assessment |
| `docs/SITE_PLAN.md` | Site map, page content and feature backlog |
| `PLAN.md`, `DECISIONS.md` | Build plan and decision log |

## What-if forecast

After an estimate, enter an explicit forecast start and a proposed dose, first-dose time, interval, infusion
duration and count. The engine reuses the same fitted posterior and recorded dose history for two paired
scenarios: no additional doses and the user proposal. It reports concentration bands and interval AUC over
0-24 and 0-48 hours. It never reads the system clock or tells the user to administer or withhold a dose.
Forecasts assume unchanged pharmacokinetics and renal function for 48 hours and are withheld for a degenerate fit.

## Validation headline

Simulation-estimation, 2000 virtual patients per scenario, AUC24 from the posterior median
(full tables in [validation/report.md](validation/report.md)):

| Scenario | MPE % [95% CI] | RMSE % [95% CI] | 90% interval coverage |
|---|---|---|---|
| Prior only | 8.9 [7.0, 10.7] | 45.8 [42.8, 49.3] | 90.0% |
| 1 level (trough) | 3.9 [2.4, 5.2] | 32.7 [30.8, 34.9] | 88.2% |
| 2 levels (peak + trough) | 2.9 [1.6, 4.2] | 30.7 [29.1, 32.6] | 87.5% |
| 2 levels, simulated V1 55.9 L and estimated V1 58.4 L | 3.2 [1.9, 4.5] | 30.6 [29.0, 32.4] | 87.8% |

The first three scenarios use the same model to simulate and estimate. The paired V1 arm changes one population
parameter only; it does not test structural misspecification, determine which V1 is correct or provide clinical validation.
The study also does not test 24/48-hour forecast accuracy or proposed regimens against observed outcomes.

## Model provenance

The Goti 2018 full text was not accessible; parameter values were verified against several independent secondary
publications that reproduce the final model. Items that could not be confirmed (CrCl weight basis, CrCl handling in
hemodialysis, SCr floor boundary, IIV conversion) are flagged UNVERIFIED in the model file, the spec and the UI's
model-info drawer. See [docs/pk_model_spec.md](docs/pk_model_spec.md).

Every estimate also carries an audit record with the application version, build commit, SHA-256 of the model JSON
as UTF-8 text with LF newlines, SHA-256 of the normalized request and sampling seed (REQ-069). The results view shows the full values. Exact
numeric reproduction also requires the same locked numerical environment; D-060 documents cross-platform drift.

## License
MIT
