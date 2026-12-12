#!/usr/bin/env bash
# local one-shot mirror of ci.yml
# SKIP_E2E=1 skips playwright (traceability then fails on missing report, by design)
# BASE_URL points e2e at running stack (default http://localhost:5173)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
rm -rf reports && mkdir -p reports  # stale reports would mask a skipped runner
step() { printf '\n== %s\n' "$*"; }

step ruff
ruff check .
step mypy
mypy
step pytest
python -m pytest --junitxml=reports/pytest-junit.xml -q

step web typecheck/lint/vitest
(cd web && npm run typecheck && npm run lint && npm run test:ci)

if [[ "${SKIP_E2E:-0}" == 1 ]]; then
  step "e2e SKIPPED (SKIP_E2E=1): traceability will fail on missing playwright report"
else
  step "e2e against ${BASE_URL:=http://localhost:5173}"
  curl -fsS "$BASE_URL" >/dev/null || { echo "e2e: nothing at $BASE_URL; start stack or set SKIP_E2E=1" >&2; exit 1; }
  (cd web && BASE_URL="$BASE_URL" PLAYWRIGHT_JUNIT_OUTPUT_NAME="$ROOT/reports/playwright-junit.xml" \
    npm run e2e -- --reporter=list,junit)
fi

step sbom
scripts/sbom.sh
step traceability
python scripts/traceability.py
