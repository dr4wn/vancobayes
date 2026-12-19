# Software Bill of Materials

Mock design history file for an educational portfolio project. Educational demo. Not for clinical use.

CycloneDX SBOMs for the shipped (runtime) components of VancoBayes. The SOUP assessment that uses
them is DHF-SOUP-001 (`../soup.md`).

## Files

| File | Scope | CycloneDX spec | Root component | Components | Dependency entries |
|---|---|---|---|---|---|
| `sbom-python.cdx.json` | Python runtime dependencies from `pyproject.toml` `[project].dependencies` and their transitive dependencies | 1.6 | `vancobayes` 0.1.0 (type application) | 16 | 17 |
| `sbom-npm.cdx.json` | npm packages shipped in the web bundle (`--omit dev`) from `web/package-lock.json` | 1.7 | `vancobayes-web` 0.1.0 | 88 | 89 |

Last generated 2026-12-12 with `bash scripts/sbom.sh` (after the dependency lock, D-032).

On 2026-12-19 (D-061) argon2-cffi, argon2-cffi-bindings, cffi and pycparser were removed from
`sbom-python.cdx.json` by hand, with their dependency entries, rather than by re-running the script;
no other component changed. The counts above are after that edit. `sbom-npm.cdx.json` was stale (it
lacked pyodide, emscripten and ws, added by the demo build, D-060) and on 2026-12-19 (D-062) was replaced by
the `sbom` artifact of CI run 50478492102 on this branch (`scripts/sbom.sh` on Linux, same
`web/package-lock.json`); it differs from the old file by exactly those three components, 88 in total.

## How they are generated

`scripts/sbom.sh` (also available as `make sbom`):

1. **Python:** creates a throwaway venv and installs only the runtime dependencies listed in
   `pyproject.toml` (dev tools are excluded), constrained to the exact versions in
   `requirements.lock` (`pip install -c requirements.lock`). It then runs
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

## Version consistency

The Python dependencies are locked in `requirements.lock` (D-032), and the same constraints are
applied in `api/Dockerfile`, CI and `make install`. The Python SBOM therefore lists the versions
that ship. On 2026-12-12 all 16 components in `sbom-python.cdx.json` matched `requirements.lock`
exactly (e.g., numpy 2.5.5, scipy 1.18.1, pydantic 2.14.4, fastapi 0.168.0, starlette 1.10.0,
uvicorn 0.56.0). The npm SBOM matches what `npm ci` installs, because `web/package-lock.json` pins
exact versions.

## Known limitations

Neither SBOM covers the CPython interpreter or the container base images (`python:3.12-slim`,
`node:22-alpine`, `nginx:alpine`, pinned by digest since D-062), or the browser.
