# VancoBayes

**Educational demo. Not for clinical use.**

Bayesian (MAP) estimation of individual vancomycin pharmacokinetics from patient covariates and measured levels,
using the Goti et al. 2018 two-compartment population model. Predicts steady-state AUC24, plots the
concentration-time curve with uncertainty, and ranks candidate regimens by probability of reaching AUC24/MIC
400-600. Built as a portfolio project, with a mock design history file written as if it were Software as a
Medical Device.

![Results, light theme](docs/screenshots/results-stable-light.png)

## Quickstart

Requires Docker with Compose (on a Mac, Docker Desktop; images are multi-arch, so Apple Silicon works).

```bash
docker compose up --build
```

Open http://localhost:8080 and choose **Load sample patient**.

Accounts are optional. The demo does not send real email: messages land as JSON files in the `vbdata`
volume, and `scripts/demo_mail.sh` prints the latest verification and reset links
(`scripts/demo_mail.sh 5` for the last five).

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

Start the API:

```bash
VANCOBAYES_MAIL_OUTBOX=mail-outbox uvicorn api.app:app --port 8000 --no-proxy-headers
```

`--no-proxy-headers` keeps the real client address for rate limiting; mail (verification and reset links)
is written to `mail-outbox/`. Accounts and contact messages go to `data/vancobayes.db`.
For `make e2e`, also set `VANCOBAYES_TRUSTED_PROXIES=127.0.0.1/32` (test only: the auth tests send a random
`X-Real-IP` per test through the Vite proxy so per-IP throttles do not leak between tests; never trust
loopback in a deployment).

In a second terminal:

```bash
cd web && npm run dev
```

Open http://localhost:5173 (the Vite dev server proxies `/api` to port 8000).

### Static demo (in-browser engine)

The same app can run with no server: the engine and the API's input checks (`api/core.py`) run under
[Pyodide](https://pyodide.org) in a web worker, and accounts, contact and email are hidden. A first-load
dialog must be acknowledged. `.github/workflows/pages.yml` builds it for GitHub Pages (D-060).

```bash
cd web && VITE_TRANSPORT=pyodide npm run dev   # or: npm run build:demo
PYTHON=python3 npm run test:pyodide             # pyodide output vs native python, downloads ~25 MB once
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
| `api/` | FastAPI service: estimation, accounts (Argon2id, server-side sessions, email verification, reset) and contact form on SQLite; `api/openapi.yaml` is the contract |
| `web/` | React + Vite + TypeScript + Tailwind site: landing `/`, calculator `/app`, contact, sign in/up, home, account; Vitest and Playwright tests |
| `validation/` | Simulation-estimation study (`python -m validation.run_study`), report and figures |
| `docs/pk_model_spec.md` | Cited model specification |
| `docs/dhf/` | Intended use, device determination, IEC 62304 class, ISO 14971 hazard analysis, SRS, SOUP, SBOM, traceability, account design (`auth_design.md`), security assessment |
| `docs/SITE_PLAN.md` | Site map, page content and feature backlog |
| `PLAN.md`, `DECISIONS.md` | Build plan and decision log |

## Validation headline

Simulation-estimation, 2000 virtual patients per scenario, AUC24 from the posterior median
(full tables in [validation/report.md](validation/report.md)):

| Scenario | MPE % [95% CI] | RMSE % [95% CI] | 90% interval coverage |
|---|---|---|---|
| Prior only | 8.9 [7.0, 10.7] | 45.8 [42.8, 49.3] | 90.0% |
| 1 level (trough) | 3.9 [2.4, 5.2] | 32.7 [30.8, 34.9] | 88.2% |
| 2 levels (peak + trough) | 2.9 [1.6, 4.2] | 30.7 [29.1, 32.6] | 87.5% |

The same model simulates and estimates, so these numbers describe estimator behavior, not real-world accuracy.

## Model provenance

The Goti 2018 full text was not accessible; parameter values were verified against several independent secondary
publications that reproduce the final model. Items that could not be confirmed (CrCl weight basis, CrCl handling in
hemodialysis, SCr floor boundary, IIV conversion) are flagged UNVERIFIED in the model file, the spec and the UI's
model-info drawer. See [docs/pk_model_spec.md](docs/pk_model_spec.md).

## License
MIT
