# Security assessment for the contact form and site

Document ID: DHF-SEC-001 · Version 1.2 · Date 2026-12-26 · Status: draft

D-061 retired user accounts. The [previous assessment](https://github.com/dr4wn/vancobayes/blob/79335bb/docs/dhf/security_assessment.md) preserves the full findings.

Mock design history file for an educational portfolio project. Educational demo. Not for clinical use.

This assessment covers the contact form (`api/contact.py`, `api/guard.py`, `api/db.py`), nginx and Compose under REQ-053, REQ-058, REQ-059 and REQ-063. See [hazard analysis](hazard_analysis.md) for the dosing engine.

## Threat model

The assets are contact messages (name, email, text and IP) and service availability. Assume an anonymous attacker can send requests from many IP addresses without host access. The calculator does not persist patient inputs or results.

| Threat | Main controls |
|---|---|
| CSRF | `X-Requested-With: fetch` plus same-origin `Origin` or `Sec-Fetch-Site`; no CORS |
| XSS, clickjacking | React escaping; CSP `script-src 'self'`; `frame-ancestors 'none'` |
| IP spoofing to dodge throttles | `X-Real-IP` trusted only from configured proxies (default none); uvicorn `--no-proxy-headers` |
| Unbounded storage | age-based retention and row cap on the contact table |
| Supply chain (vulnerable or tampered dependency, moved action tag or image tag) | `requirements.lock`, `requirements-dev.lock` and `web/package-lock.json`; CI `audit` job runs `pip-audit` and `npm audit` and fails on known vulnerabilities; GitHub Actions pinned by commit SHA; base images pinned by digest; Dependabot for pip, npm, github-actions and docker (D-062) |

## Red team rounds

Four historical review rounds covered the API, deployment and browser. The findings below still apply to the current scope. Contact regression tests are in `tests/api/test_contact.py`.

| ID | Severity | Finding | Status |
|---|---|---|---|
| RT1-5, RT3-2 | Medium | Forged `X-Forwarded-For`/`X-Real-IP` let attackers rotate throttle keys | Fixed: trusted-proxy list, default empty (D-054) |
| RT2-1..3 | Low | CORS preflight answered, guard passed with `X-Requested-With` alone, trailing-slash redirect | Fixed (D-055) |
| RT3-1 | Medium | Contact storage could grow without limit | Fixed with retention and row caps (D-058) |
| RT4-3 | Info | The docker host can reach the api bridge and skip nginx limits | Comment corrected; api throttles still apply and forged IP headers are ignored |

Round 2 (browser) found no way in.

## Residual risks

- Distributed attackers with many IPs can still fill the contact table up to its 5000-row cap (5 messages per IP per hour), pushing out older messages.
- Locally built images can contain the build machine's proxy CA when built with the sandbox shim Dockerfiles; CI images do not.
- The nginx master process runs as root (standard image behaviour; workers drop privileges).
- Supply chain: the audit job runs on push and pull request only, so an advisory published later shows at the next run; Dependabot covers pip, npm, actions and images, but its pip updater does not rewrite the two lock files, so those are bumped by hand; lock files carry no hashes (`pip install --require-hashes` not used); the digests pin the base image, not the packages the image's own OS ships.
- No alerting on throttle spikes. Add it before any real deployment.
