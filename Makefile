.PHONY: audit audit-python install lint typecheck test e2e sbom trace check up

BASE_URL ?= http://localhost:5173

install:
	pip install -c requirements.lock -c requirements-dev.lock -r requirements-pillow.lock -e '.[dev]'
	cd web && npm ci

lint:
	ruff check .
	cd web && npm run lint

typecheck:
	mypy
	cd web && npm run typecheck

test:
	mkdir -p reports
	python -m pytest --junitxml=reports/pytest-junit.xml -q
	cd web && npm run test:ci

e2e:
	mkdir -p reports
	cd web && BASE_URL=$(BASE_URL) PLAYWRIGHT_JUNIT_OUTPUT_NAME=$(CURDIR)/reports/playwright-junit.xml \
		npm run e2e -- --reporter=list,junit

audit: audit-python
	cd web && npm audit --audit-level=low

audit-python:
	pip-audit --no-deps --disable-pip -r requirements.lock -r requirements-dev.lock
	# Resolve the source pin so OSV checks the installed version before it appears on PyPI.
	pip-audit --strict -s osv -r requirements-pillow.lock

sbom:
	scripts/sbom.sh

trace:
	python scripts/traceability.py

check:
	scripts/check_all.sh

up:
	docker compose up --build
