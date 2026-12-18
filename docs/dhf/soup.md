# SOUP List: VancoBayes

Document ID: DHF-SOUP-001 · Version 0.3 · Date 2026-12-12 · Status: draft

Mock design history file for an educational portfolio project. Educational demo. Not for clinical use.

## 1. Purpose

Identifies the software of unknown provenance (SOUP) in the VancoBayes software system and records,
for each runtime item: version (IEC 62304 8.1.2), manufacturer, purpose, the functional and
performance requirements the system relies on (5.3.3), the hardware and software it needs (5.3.4),
how known anomalies are reviewed (7.1.3), and the hazards a SOUP failure could contribute to
(7.1.2; hazard IDs from DHF-HA-001). The software safety class is C (DHF-SWC-001), so every runtime
SOUP item is treated as able to contribute to a hazardous situation unless stated otherwise.

## 2. Sources of version information

| Ecosystem | Source | Note |
|---|---|---|
| Python | `requirements.lock` (exact `==` pins for all 20 runtime packages, D-032), applied as pip constraints (`-c requirements.lock`) in `api/Dockerfile`, `.github/workflows/ci.yml`, `Makefile` (`install`) and `scripts/sbom.sh`; cross-checked against `docs/dhf/sbom/sbom-python.cdx.json` and `importlib.metadata` in the development environment on 2026-12-12 | `pyproject.toml` still declares minimum versions (`>=`); the lock is what Docker, CI and the SBOM install. |
| npm | `web/package-lock.json` (lockfileVersion 3) | Exact versions locked; `npm ci` in `web/Dockerfile` and CI installs exactly these. |
| Container base images | `api/Dockerfile` (`python:3.12-slim`), `web/Dockerfile` (`node:22-alpine` build stage, `nginx:alpine` runtime) | Tags float, not pinned by digest. |

**Configuration status (closed for Python packages; DHF-HA-001 NI-13):** all 16 versions in
`requirements.lock` match `sbom-python.cdx.json` exactly. In the development environment, 15 of 16
match. The exception is `idna`: 3.19 is installed, 3.22 is locked. It is a transitive dependency
(via anyio) used for hostname encoding and has no role in the safety-relevant paths. A fresh
`make install` would align it. The pytest and Vitest results quoted in DHF-HA-001 v0.3 were obtained
with the locked versions of NumPy, SciPy, Pydantic, FastAPI, Starlette and Uvicorn. The seeded
posterior samples (REQ-019, `test_samples_reproducible_with_seed`) depend on the NumPy random stream,
which NumPy does not guarantee to be identical across versions; the lock fixes it. Still open:
CPython itself differs (3.13.18 in development, 3.12 in Docker and CI, D-029), and base-image tags
are not digest-pinned.

## 3. Runtime SOUP: Python (API service and engine)

### 3.1 Identification

| Item | Declared (`pyproject.toml`) | Locked (`requirements.lock` = SBOM = tested) | Manufacturer / maintainer | License |
|---|---|---|---|---|
| CPython | 3.11+ (`requires-python`); 3.12 in Docker and CI (D-029) | not locked; 3.13.18 in development, `python:3.12-slim` in Docker | Python Software Foundation | PSF-2.0 |
| NumPy | >=1.26 | 2.5.5 | NumPy project (NumFOCUS-sponsored) | BSD-3-Clause |
| SciPy | >=1.11 | 1.18.1 | SciPy project (NumFOCUS-sponsored) | BSD-3-Clause |
| FastAPI | >=0.110 | 0.168.0 | FastAPI project (open source) | MIT |
| Starlette (via FastAPI) | transitive | 1.10.0 | Encode / Starlette project | BSD-3-Clause |
| Pydantic | >=2.6 | 2.14.4 | Pydantic project | MIT |
| pydantic-core | transitive | 2.50.5 | Pydantic project | MIT |
| Uvicorn | >=0.27 | 0.56.0 | Encode / Uvicorn project | BSD-3-Clause |
| argon2-cffi | >=23.1 | 25.1.0 | Hynek Schlawack and contributors | MIT |
| argon2-cffi-bindings (via argon2-cffi) | transitive | 26.2.0 | Hynek Schlawack and contributors (bundles the Argon2 reference C implementation, CC0-1.0 / Apache-2.0) | MIT |
| cffi (via argon2-cffi-bindings) | transitive | 2.1.1 | CFFI project (Armin Rigo, Maciej Fijalkowski) | MIT-0 |
| pycparser (via cffi) | transitive | 3.0 | Eli Bendersky | BSD-3-Clause |
| SQLite (via CPython `sqlite3`) | not declared (stdlib module) | not locked; library linked into the Python build (3.53.1 in development, Debian bookworm package in `python:3.12-slim`); needs >= 3.35 for `DELETE ... RETURNING` | SQLite project (D. Richard Hipp) | Public domain |

Transitive runtime packages (locked and in the SBOM, not directly used by project code): anyio 4.16.0,
h11 0.16.0, click 8.5.1, idna 3.22, annotated-types 0.8.0, annotated-doc 0.0.7, typing-extensions
4.16.0, typing-inspection 0.4.5, opentelemetry-api 1.46.1. They
carry the same review obligation and are covered by the SBOM-based anomaly review (section 6). Their
direct hazard contribution is limited to service availability (HZ-20) and request handling.

### 3.2 Requirements relied upon and hazard impact

| Item | Purpose in VancoBayes | Functional / performance requirements relied upon | Where used | Failure could contribute to |
|---|---|---|---|---|
| CPython | Runtime for engine and API | Correct IEEE-754 float arithmetic, `math`, `datetime` with UTC offsets, `json`, `importlib.resources` | All Python code | HZ-12, HZ-14, HZ-16 |
| NumPy | Array math for PK superposition, posterior samples, percentiles | Correct vectorized `exp`, broadcasting, `linalg.eigh` for symmetric matrices, `percentile`, `random.default_rng(seed).multivariate_normal` producing draws with the given mean and covariance, and `Generator.choice` with probability weights for importance resampling (`vancobayes/estimation.py::_sir`, REQ-019), reproducible for a fixed seed and version | `vancobayes/pk.py`, `estimation.py`, `regimen.py`, `service.py` | HZ-12 (wrong concentrations, AUC), HZ-14 (covariance, sampling) |
| SciPy | MAP optimization and AUC integration | `optimize.minimize` with `L-BFGS-B` and bounded `Nelder-Mead` reaching a local minimum within tolerance. The engine checks `OptimizeResult.success` and records a `numerical_issue` when neither L-BFGS-B nor the polish reports it (`estimation.py::estimate`; `tests/engine/test_numerical.py::test_non_convergence_reported`). A reported `success` does not guarantee the global minimum; `integrate.trapezoid` correct; performance: estimate within the time limit in `tests/engine/test_service.py::test_performance_three_levels_1000_samples` | `vancobayes/estimation.py::estimate`, `service.py::run_estimate` | HZ-14 (non-convergence gives a wrong MAP) |
| Pydantic / pydantic-core | Request validation at the trust boundary | Strict types (no str-to-number or int-to-bool coercion), `extra="forbid"`, `AfterValidator` invocation, ISO 8601 datetime parsing with offsets, error `loc` paths | `api/schemas.py` | HZ-01, HZ-02, HZ-05, HZ-08, HZ-16, HZ-19 (an input that should be rejected is accepted) |
| FastAPI | HTTP routing, request parsing, 422 error responses, response serialization | Request body validated against `EstimateRequest` before the handler runs; `RequestValidationError` returns 422 with detail; JSON serialization of the response. **Observed behavior:** a NaN float in the response dict is serialized as `null` with HTTP 200 (DHF-HA-001 NI-04) | `api/app.py` | HZ-01 to HZ-09 (validation bypass), HZ-14 (non-finite output passed on), HZ-20 |
| Starlette | ASGI toolkit beneath FastAPI | CORS middleware restricts origins as configured; `FileResponse` for the contract | `api/app.py` | HZ-20 |
| argon2-cffi (+ bindings, cffi, pycparser) | Password hashing for accounts (REQ-054) | `PasswordHasher(time_cost=3, memory_cost=19456, parallelism=1)` produces Argon2id hashes (m=19 MiB, t=3, p=1, above the OWASP minimum m=19 MiB, t=2, p=1); `verify` raises on mismatch and never accepts a wrong password; `check_needs_rehash` reports parameter changes (`tests/api/test_auth.py::test_password_stored_as_argon2id_only`, `test_rehash_on_login_when_parameters_change`); verify time independent of whether the account exists when checked against a dummy hash (`test_login_timing_independent_of_account`) | `api/auth.py` | No clinical hazard (accounts do not gate the calculator). Security: account takeover if hashing were weak or verification accepted wrong passwords; HZ-20 (CPU and memory exhaustion under hash floods, bounded by 2 hash slots plus 4 waiters (0.5 s) per process, the rest 503 at once, p=1, and rate limits; `test_hash_overload_503_and_gives_back_budget`) |
| SQLite (stdlib `sqlite3`) | Storage for accounts, sessions, tokens, throttle counters, audit log, contact messages | Parameterized queries never interpret bound values as SQL; `BEGIN IMMEDIATE` serializes writers (throttle counts cannot be overshot); `DELETE ... RETURNING` consumes single-use tokens atomically; foreign keys with `ON DELETE CASCADE` remove sessions and tokens with the account | `api/db.py`, `api/auth.py`, `api/guard.py`, `api/contact.py` | No clinical hazard; security: token reuse or throttle bypass if atomicity failed; HZ-20 (database locked or volume full) |
| Uvicorn | ASGI server | Serves HTTP/1.1 on the configured port; runs sync handlers in a threadpool without corrupting per-request state; with `--no-proxy-headers` reports the real TCP peer as `request.client` (client IP for throttling, `api/guard.py::client_ip`) | `api/Dockerfile` CMD, CI | HZ-20; HZ-17 if responses were mixed between requests (no shared mutable state exists in handlers; the model dict is cached and read-only by convention, `vancobayes/model.py::load_model`) |

Hardware and software required (5.3.4): any x86-64 or arm64 host able to run the Docker images,
or Python 3.12+ with the packages above. No GPU, no network access beyond browser-to-API.

## 4. Runtime SOUP: web client (shipped in the browser bundle)

### 4.1 Identification

All versions from `web/package-lock.json`.

| Item | Version | Manufacturer / maintainer | License |
|---|---|---|---|
| react | 19.3.1 | Meta Platforms and community | MIT |
| react-dom | 19.3.1 | Meta Platforms and community | MIT |
| recharts | 3.11.3 | Recharts project (open source) | MIT |
| @radix-ui/react-dialog | 1.3.4 | Radix UI (WorkOS) | MIT |
| @radix-ui/react-dropdown-menu | 2.2.4 | Radix UI (WorkOS) | MIT |
| lucide-react | 1.90.0 | Lucide contributors | ISC |
| clsx | 2.1.1 | Luke Edwards | MIT |
| tailwind-merge | 3.7.3 | tailwind-merge project | MIT |
| @fontsource-variable/inter | 5.3.1 | Fontsource project (Inter typeface by Rasmus Andersson) | OFL-1.1 |
| pyodide (static demo build only, D-060) | 314.0.8; fetched at run time from jsDelivr at the same version: CPython 3.14.2, numpy 2.4.6, scipy 1.18.0, pydantic 2.12.5, pydantic_core 2.41.5 | Pyodide project | MPL-2.0 |

Shipped transitive packages (85 components in total in `sbom-npm.cdx.json`) include the d3 modules
(e.g., d3-scale 4.0.3, d3-shape 3.2.1), @reduxjs/toolkit 2.16.0, immer 11.2.14, react-redux 9.3.1
and victory-vendor 38.2.0 (via recharts); @floating-ui/dom 1.8.0 and react-remove-scroll 2.7.2 (via
Radix); and scheduler 0.28.0 (via react-dom).

### 4.2 Requirements relied upon and hazard impact

| Item | Purpose | Requirements relied upon | Where used | Failure could contribute to |
|---|---|---|---|---|
| react / react-dom | UI rendering and state | Rendering reflects current state; `useMemo` recomputes when dependencies change (the stale-result notice relies on this, `web/src/App.tsx::outdated`); controlled inputs show the value the user typed | All components | HZ-15, HZ-17 (stale or wrong values displayed), HZ-08 (radio state) |
| recharts | Concentration-time chart | Plots series at the given coordinates on linear axes; reference areas and lines placed at the given values (target band, extrapolation marker) | `web/src/components/ConcChart.tsx` | HZ-15, HZ-18 (misdrawn fit hides or invents a poor fit), HZ-03 (extrapolation marker) |
| @radix-ui/react-dialog, react-dropdown-menu | Model drawer, sample menu | Accessible focus management and keyboard operation (REQ-037); the menu selects the item activated | `web/src/components/ui/sheet.tsx`, `ui/dropdown-menu.tsx`, `ModelDrawer.tsx`, `SampleMenu.tsx` | HZ-13 (UNVERIFIED disclosure not reachable); wrong sample loaded (synthetic data only) |
| lucide-react | Icons, including warning severity icons | Correct icon rendered; severity is also conveyed in text, so the icon is not safety-relevant on its own | `Results.tsx::Warnings` and others | none beyond cosmetic (severity is redundant in text) |
| clsx, tailwind-merge | CSS class composition | Deterministic class merging | `web/src/lib/utils.ts::cn` | Warning styling (HZ-18, minor) |
| @fontsource-variable/inter | Typeface with tabular numerals | Glyphs render digits unambiguously | `web/src/index.css` | Misread numbers (HZ-01, minor) |
| pyodide | Runs the engine and API input checks in the static demo | Same results as native CPython, NumPy and SciPy within rel 1e-6 and the same Pydantic accept/reject outcomes (`npm run test:pyodide`, run before each Pages deploy) | `web/src/api/pyodide-engine.ts`, `pyodide.worker.ts` | As CPython, NumPy, SciPy and Pydantic in 3.2 (demo build only) |

The browser (any current Chromium, Firefox or Safari) is also SOUP. The system relies on
`Date` time-zone offset handling for `datetime-local` conversion (`web/src/lib/time.ts`, HZ-16).
Testing covers Chromium (Playwright) and jsdom (Vitest) only.

## 5. Build, test and deployment tools (not shipped as executable code)

These do not run in production, but they affect what is built or what is verified. Versions
are from `pip show` (Python) and `web/package-lock.json` (npm).

| Tool | Version | Role | Impact if faulty |
|---|---|---|---|
| tailwindcss, @tailwindcss/vite | 4.3.5 | Generates the CSS shipped to the browser | Warning or banner styling and contrast (REQ-001, REQ-037); checked by the axe scan |
| vite, @vitejs/plugin-react | 8.4.2, 6.3.1 | Bundles the web client | Wrong bundle; covered by e2e against the built app in CI |
| typescript | 5.9.3 | Type checking, transpilation | Type errors missed |
| nginx (image `nginx:alpine`) | floating tag | Serves the built client and proxies `/api` in Docker (`web/nginx.conf`) | HZ-20 |
| Node.js (`node:22-alpine`; dev 22.23.5) / npm 10.9.9 | 22.x | Build-time runtime | Build failure |
| pytest | 9.1.1 | Python test runner, JUnit XML for traceability | False pass or fail; mitigated by independent verification (PLAN.md phase 5) |
| httpx | 0.29.0 | FastAPI TestClient transport | API tests |
| jsonschema, PyYAML | 4.26.0, 6.0.3 | Response validation against `api/openapi.yaml` in tests | Contract violations missed |
| matplotlib | 3.11.2 | Validation report figures | Report figures only |
| mypy, ruff | 2.3.1, 0.17.7 | Static analysis | Defects missed |
| vitest, jsdom, @testing-library/* | 5.1.2, 31.2.0, react 16.3.3 / dom 10.4.2 / user-event 14.6.15 / jest-dom 8.0.0 | Web unit and component tests | False pass or fail |
| @playwright/test | 1.63.0 | End-to-end tests and screenshots | False pass or fail |
| @axe-core/playwright | 4.14.1 | Accessibility scan (REQ-037) | Accessibility defects missed |
| eslint, typescript-eslint, eslint-plugin-react-hooks | 10.17.0, 8.75.0, 7.1.1 | Linting (hooks rules protect `useMemo` dependency correctness, HZ-17) | Defects missed |
| openapi-typescript | 7.13.0 | Generates `web/src/api/schema.d.ts` from the contract | Client and contract drift |
| cyclonedx-bom (cyclonedx-py), @cyclonedx/cyclonedx-npm | 9.0.2, 7.0.1 | SBOM generation | Incomplete SBOM |
| GitHub Actions (`actions/checkout@v4`, `setup-python@v5`, `setup-node@v4`, `upload-artifact@v4`) | major tags | CI execution | CI evidence unreliable |

## 6. Known-anomaly review approach

Planned, not yet performed for a release:

1. **Trigger:** before each release, and whenever a SOUP version changes in the lock files.
2. **Sources:** the SBOMs in `docs/dhf/sbom/` checked against OSV / GitHub Security Advisories (for
   example `pip-audit` and `npm audit`, neither configured in CI yet), plus release notes and issue
   trackers of the items in sections 3 and 4 for the versions in use.
3. **Focus for numerical SOUP (NumPy, SciPy):** changes to `optimize.minimize` (L-BFGS-B,
   Nelder-Mead bounds handling), `linalg.eigh` and the random `Generator` streams. Any change is
   followed by a re-run of the ODE cross-check, noiseless recovery and validation study (REQ-013 to
   REQ-019, REQ-039).
4. **Focus for validation SOUP (Pydantic, FastAPI):** changes to strict-mode coercion, datetime
   parsing and float serialization, followed by a re-run of `tests/api/test_api.py`.
5. **Record:** anomaly, affected hazard (DHF-HA-001), assessment (applicable or not, why) and
   action, kept in a SOUP anomaly log in this folder (planned).

## 7. Summary

| Category | Count |
|---|---|
| Runtime SOUP, Python, directly used (incl. CPython and Starlette) | 8 |
| Runtime SOUP, web, direct dependencies | 9 |
| Runtime SOUP, total listed individually | 17 (Python versions locked in `requirements.lock`) |
| SBOM components (all transitive, shipped) | Python 16, npm 85 (see `docs/dhf/sbom/README.md`) |
| Build, test and deployment tools | 17 rows (section 5) |
