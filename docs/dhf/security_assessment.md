# Security assessment: contact and site pages (accounts retired)

Document ID: DHF-SEC-001 · Version 1.1 · Date 2026-12-19 · Status: draft

> Version 1.1 (D-061): user accounts were removed. Rows marked *Retired* describe account code that exists only in git history at commit 9c0c34b; they are kept as the record of what was tested. The contact form, client-IP handling, CSRF guard, nginx limits and security headers are still in scope.

Mock design history file for an educational portfolio project. Educational demo. Not for clinical use.

Scope: the contact form (`api/contact.py`, `api/guard.py`, `api/db.py`), the nginx front end (`web/nginx.conf`) and the compose deployment. Until D-061 it also covered the account system (`api/auth.py`, `api/mail.py`). The dosing engine and `/api/estimate` are covered by `hazard_analysis.md`. Requirements: REQ-053, REQ-058, REQ-059 and REQ-063 in `srs.md` (REQ-054 to REQ-057, REQ-060 to REQ-062 and REQ-064 retired).

## Threat model

Assets are contact messages (sender name, email, text and IP) and service availability. Before D-061 they also included account credentials, sessions, account email addresses and the audit log. The attacker is anonymous on the internet, knows victims' email addresses, and can send requests from many IP addresses. They have no access to victims' inboxes or to the host. A clinical-data asset is out of scope: the app stores no patient data, and estimates are computed per request and never saved.

| Threat | Main controls |
|---|---|
| Password guessing, credential stuffing | Argon2id (m=19 MiB, t=3, p=1); login throttles per (email, IP), per IP and per email; nginx `limit_req` (*Retired*, D-061) |
| Account enumeration | identical 202 bodies for signup, resend and forgot; one login failure message; dummy hash for unknown emails and bad verify links (*Retired*, D-061) |
| Account pre-hijacking | verify links activate only the password bound to that link, re-entered at verify time (*Retired*, D-061) |
| Session theft or fixation | random 256-bit token, stored as SHA-256; `__Host-` cookie, HttpOnly, Secure, SameSite=Lax; new token at login; idle and absolute timeouts; logout deletes the session on the server (*Retired*, D-061) |
| CSRF | `X-Requested-With: fetch` plus same-origin `Origin` or `Sec-Fetch-Site`; no CORS (SameSite=Lax cookie retired with accounts, D-061) |
| XSS, clickjacking | React escaping; CSP `script-src 'self'`; `frame-ancestors 'none'` |
| Mail bombing, mail denial | silent mail quota per canonical inbox, split per client IP (*Retired*, D-061) |
| Hash-flood CPU exhaustion | 2 concurrent hash slots, short queue, then 503 with Retry-After (*Retired*, D-061) |
| IP spoofing to dodge throttles | `X-Real-IP` trusted only from configured proxies (default none); uvicorn `--no-proxy-headers` |
| Secrets in logs | (*Retired*, D-061: no tokens, mail or audit log remain; nginx token redaction removed with them) |
| Unbounded storage | age-based retention and row cap on the contact table (audit table dropped by D-061) |
| Supply chain (vulnerable or tampered dependency, moved action tag or image tag) | `requirements.lock`, `requirements-dev.lock` and `web/package-lock.json`; CI `audit` job runs `pip-audit` and `npm audit` and fails on known vulnerabilities; GitHub Actions pinned by commit SHA; base images pinned by digest; Dependabot for pip, npm, github-actions and docker (D-062) |

## Red team rounds

Four rounds of independent agents attacked the running system, each with the source code and a live stack. Rounds 1 and 3 attacked the API and the deployment, round 2 attacked through a browser, and round 4 re-tested every fix and attacked the fixes themselves. Every fixed finding had a regression test in `tests/api/test_auth.py` or `web/e2e/auth.spec.ts` (both removed by D-061, in history at 9c0c34b); findings that still apply to the contact form are tested in `tests/api/test_contact.py`.

| ID | Severity | Finding | Status |
|---|---|---|---|
| RT1-1 | High | An attacker could sign up first for a victim's address; when the victim verified, the attacker's password stayed valid (pre-hijacking) | Fixed: verify needs token plus the password bound to it (D-051) *Retired with accounts (D-061)* |
| RT1-2 | Medium | Failed logins from one IP could lock the owner out | Fixed: per-(email, IP) bucket fills before the per-email one (D-053) *Retired with accounts (D-061)* |
| RT1-3 | Medium | `+tag` and gmail-dot aliases got around the mail quota | Fixed: quota keyed on canonical inbox (D-052) *Retired with accounts (D-061)* |
| RT1-4 | Low | Control characters got around the password blocklist | Fixed: Cc/Cf characters rejected *Retired with accounts (D-061)* |
| RT1-5, RT3-2 | Medium | Forged `X-Forwarded-For`/`X-Real-IP` let attackers rotate throttle keys | Fixed: trusted-proxy list, default empty (D-054) |
| RT2-1..3 | Low | CORS preflight answered, guard passed with `X-Requested-With` alone, trailing-slash redirect | Fixed (D-055) |
| RT3-1 | Medium | Audit and contact tables could grow without limit | Fixed: retention and row caps (D-058); contact part still applies, audit table dropped (D-061) |
| RT3-3 | Medium | Live tokens printed to container logs by console mail | Fixed: outbox transport, console opt-in (D-057) *Retired with accounts (D-061)* |
| RT3-4 | Medium | Argon2 floods could starve the shared threadpool | Fixed: hash slots and 503 (D-058) *Retired with accounts (D-061)* |
| RT4-1 | Medium | Canonical-inbox quota let one IP starve an owner of verify and reset mail | Fixed: per-(inbox, IP) 3/h plus inbox 10/h (D-059) *Retired with accounts (D-061)* |
| RT4-2 | Low | Flooding failures past the 5000-row cap purged earlier audit evidence | Fixed: authenticated events capped separately at 50000 (D-059) *Retired with accounts (D-061)* |
| RT4-3 | Info | The docker host can reach the api bridge and skip nginx limits | Comment corrected; api throttles still apply and forged IP headers are ignored |
| RT4-4 | Low | Bad verify links answered faster than live ones | Fixed: dummy Argon2 verify on the bad-link path (D-059) *Retired with accounts (D-061)* |
| RT4-5a | Low | Re-signup of an unverified address rebinds resend links to the newest password | Accepted: griefing only; the attacker's link goes to the victim's inbox, and the owner recovers by signing up again *Retired with accounts (D-061)* |
| RT4-5b | Low | Failed logins from 5+ IPs lock an email for up to 15 minutes | Accepted: trade-off against distributed guessing (`auth_design.md`) *Retired with accounts (D-061)* |

Round 2 (browser) found no way in.

## Residual risks

- Distributed attackers with many IPs can still fill the contact table up to its 5000-row cap (5 messages per IP per hour), pushing out older messages.
- Locally built images can contain the build machine's proxy CA when built with the sandbox shim Dockerfiles; CI images do not.
- The nginx master process runs as root (standard image behaviour; workers drop privileges).
- Supply chain: the audit job runs on push and pull request only, so an advisory published later shows at the next run; Dependabot covers pip, npm, actions and images, but its pip updater does not rewrite the two lock files, so those are bumped by hand; lock files carry no hashes (`pip install --require-hashes` not used); the digests pin the base image, not the packages the image's own OS ships.
- No alerting on throttle spikes. Add it before any real deployment.
- Retired with accounts (D-061): token URLs in Playwright traces, combining-mark passwords, and the lack of multi-factor authentication and breached-password checks no longer apply.
