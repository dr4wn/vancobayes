#!/usr/bin/env bash
# CycloneDX SBOMs -> docs/dhf/sbom/ (python runtime deps + npm)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/docs/dhf/sbom"
PY="${PYTHON:-python3}"
mkdir -p "$OUT"
cd "$ROOT"

command -v cyclonedx-py >/dev/null || { echo "sbom: cyclonedx-py missing (pip install cyclonedx-bom)" >&2; exit 1; }

# python: throwaway venv with only runtime deps from pyproject, so dev tooling stays out of the bom
VENV="$(mktemp -d)"
trap 'rm -rf "$VENV"' EXIT
"$PY" -m venv --without-pip "$VENV"
"$PY" -c 'import tomllib; print("\n".join(tomllib.load(open("pyproject.toml", "rb"))["project"]["dependencies"]))' \
  > "$VENV/requirements.txt"
"$PY" -m pip --python "$VENV/bin/python" install --quiet --disable-pip-version-check -c requirements.lock -r "$VENV/requirements.txt"
cyclonedx-py environment "$VENV/bin/python" --pyproject pyproject.toml --mc-type application \
  --output-reproducible -o "$OUT/sbom-python.cdx.json"
echo "sbom: wrote $OUT/sbom-python.cdx.json"

# npm: shipped (non-dev) deps only
[[ -f web/package-lock.json ]] || { echo "sbom: web/package-lock.json missing (run npm install in web/)" >&2; exit 1; }
(cd web && npx --yes @cyclonedx/cyclonedx-npm --omit dev --output-reproducible --output-file "$OUT/sbom-npm.cdx.json")
echo "sbom: wrote $OUT/sbom-npm.cdx.json"
