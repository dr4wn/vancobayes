# Software Bill of Materials

Mock design history file for an educational portfolio project. Educational demo. Not for clinical use.

CycloneDX SBOMs for the shipped (runtime) components of VancoBayes. The SOUP assessment that uses
them is DHF-SOUP-001 (`../soup.md`).

## Files

| File | Scope | CycloneDX spec | Root component | Components | Dependency entries |
|---|---|---|---|---|---|
| `sbom-python.cdx.json` | Python runtime dependencies from `pyproject.toml` `[project].dependencies` and their transitive dependencies | 1.6 | `vancobayes` 0.1.0 (type application) | 16 | 17 |
| `sbom-npm.cdx.json` | npm packages shipped in the web bundle (`--omit dev`) from `web/package-lock.json` | 1.7 | `vancobayes-web` 0.1.0 | 85 | 86 |

Last generated 2026-12-12 with `bash scripts/sbom.sh`.

## How they are generated

`scripts/sbom.sh` (also available as `make sbom`):

1. **Python:** creates a throwaway venv and installs only the runtime dependencies listed in
   `pyproject.toml` (dev tools are excluded). It then runs
   `cyclonedx-py environment <venv python> --pyproject pyproject.toml --mc-type application --output-reproducible`.
2. **npm:** runs `npx @cyclonedx/cyclonedx-npm --omit dev --output-reproducible` in `web/`, reading
   `web/package-lock.json`.

`--output-reproducible` omits timestamps and random serial numbers, so regenerating from the same
inputs gives identical files.

## Tool versions (recorded in each SBOM's `metadata.tools`)

| SBOM | Tools |
|---|---|
| Python | cyclonedx-py 9.0.2, cyclonedx-python-lib 11.14.0 |
| npm | cyclonedx-npm 7.0.1, cyclonedx-library 10.5.1, npm 10.9.9 (Node.js 22.23.5) |

## Known limitation

The Python dependencies in `pyproject.toml` are minimum-version ranges and are not locked, so the
Python SBOM records whatever versions pip resolved at generation time. On 2026-12-12 these were
newer than the tested environment for several packages (for example numpy 2.5.5 vs 2.5.3 tested,
pydantic 2.14.4 vs 2.13.5, starlette 1.10.0 vs 1.7.0, uvicorn 0.56.0 vs 0.54.0). See DHF-SOUP-001
section 2. The npm SBOM matches what `npm ci` installs, because `web/package-lock.json` pins exact
versions. Neither SBOM covers the container base images (`python:3.12-slim`, `node:22-alpine`,
`nginx:alpine`) or the browser.
