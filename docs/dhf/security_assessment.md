# Security assessment: accounts, contact and site pages

Document ID: DHF-SEC-001 · Version 1.0 · Date 2026-12-14 · Status: draft

Mock design history file for an educational portfolio project. Educational demo. Not for clinical use.

Scope: the account system (`api/auth.py`, `api/guard.py`, `api/db.py`, `api/mail.py`), the contact form (`api/contact.py`), the nginx front end (`web/nginx.conf`) and the compose deployment. The dosing engine and `/api/estimate` are covered by `hazard_analysis.md`. Design contract: `auth_design.md`. Requirements: REQ-054 to REQ-064 in `srs.md`.

## Threat model

Assets are account credentials, sessions, the email address behind each account, and the audit log. The attacker is anonymous on the internet, can create accounts, knows victims' email addresses, and can send requests from many IP addresses. They have no access to victims' inboxes or to the host. A clinical-data asset is out of scope: the app stores no patient data, and estimates are computed per request and never saved.

| Threat | Main controls |
|---|---|
| Password guessing, credential stuffing | Argon2id (m=19 MiB, t=3, p=1); login throttles per (email, IP), per IP and per email; nginx `limit_req` |
| Account enumeration | identical 202 bodies for signup, resend and forgot; one login failure message; dummy hash for unknown emails and bad verify links |
| Account pre-hijacking | verify links activate only the password bound to that link, re-entered at verify time |
| Session theft or fixation | random 256-bit token, stored as SHA-256; `__Host-` cookie, HttpOnly, Secure, SameSite=Lax; new token at login; idle and absolute timeouts; logout deletes the session on the server |
| CSRF | `X-Requested-With: fetch` plus same-origin `Origin` or `Sec-Fetch-Site`; no CORS; SameSite=Lax |
| XSS, clickjacking | React escaping; CSP `script-src 'self'`; `frame-ancestors 'none'` |
| Mail bombing, mail denial | silent mail quota per canonical inbox, split per client IP |
| Hash-flood CPU exhaustion | 2 concurrent hash slots, short queue, then 503 with Retry-After |
| IP spoofing to dodge throttles | `X-Real-IP` trusted only from configured proxies (default none); uvicorn `--no-proxy-headers` |
| Secrets in logs | token query strings redacted in nginx; mail goes to an outbox, console delivery opt-in only; audit stores email hashes |
| Unbounded storage | age-based retention and row caps on audit and contact tables |

## Red team rounds

Four rounds of independent agents attacked the running system, each with the source code and a live stack. Rounds 1 and 3 attacked the API and the deployment, round 2 attacked through a browser, and round 4 re-tested every fix and attacked the fixes themselves. Every fixed finding has a regression test in `tests/api/test_auth.py` or `web/e2e/auth.spec.ts`.

| ID | Severity | Finding | Status |
|---|---|---|---|
| RT1-1 | High | An attacker could sign up first for a victim's address; when the victim verified, the attacker's password stayed valid (pre-hijacking) | Fixed: verify needs token plus the password bound to it (D-051) |
| RT1-2 | Medium | Failed logins from one IP could lock the owner out | Fixed: per-(email, IP) bucket fills before the per-email one (D-053) |
| RT1-3 | Medium | `+tag` and gmail-dot aliases got around the mail quota | Fixed: quota keyed on canonical inbox (D-052) |
| RT1-4 | Low | Control characters got around the password blocklist | Fixed: Cc/Cf characters rejected |
| RT1-5, RT3-2 | Medium | Forged `X-Forwarded-For`/`X-Real-IP` let attackers rotate throttle keys | Fixed: trusted-proxy list, default empty (D-054) |
| RT2-1..3 | Low | CORS preflight answered, guard passed with `X-Requested-With` alone, trailing-slash redirect | Fixed (D-055) |
| RT3-1 | Medium | Audit and contact tables could grow without limit | Fixed: retention and row caps (D-058) |
| RT3-3 | Medium | Live tokens printed to container logs by console mail | Fixed: outbox transport, console opt-in (D-057) |
| RT3-4 | Medium | Argon2 floods could starve the shared threadpool | Fixed: hash slots and 503 (D-058) |
| RT4-1 | Medium | Canonical-inbox quota let one IP starve an owner of verify and reset mail | Fixed: per-(inbox, IP) 3/h plus inbox 10/h (D-059) |
| RT4-2 | Low | Flooding failures past the 5000-row cap purged earlier audit evidence | Fixed: authenticated events capped separately at 50000 (D-059) |
| RT4-3 | Info | The docker host can reach the api bridge and skip nginx limits | Comment corrected; api throttles still apply and forged IP headers are ignored |
| RT4-4 | Low | Bad verify links answered faster than live ones | Fixed: dummy Argon2 verify on the bad-link path (D-059) |
| RT4-5a | Low | Re-signup of an unverified address rebinds resend links to the newest password | Accepted: griefing only; the attacker's link goes to the victim's inbox, and the owner recovers by signing up again |
| RT4-5b | Low | Failed logins from 5+ IPs lock an email for up to 15 minutes | Accepted: trade-off against distributed guessing (`auth_design.md`) |

Round 2 (browser) found no way in.

## Residual risks

- Distributed attackers with many IPs can still lock an email's logins for 15 minutes at a time, or use up an inbox's mail quota (needs 4+ IPs per hour).
- Locally built images can contain the build machine's proxy CA when built with the sandbox shim Dockerfiles; CI images do not.
- The nginx master process runs as root (standard image behaviour; workers drop privileges).
- Playwright traces uploaded by CI on failure can contain one-time token URLs from test accounts.
- Passwords made only of combining marks count each mark toward the length rule.
- No multi-factor authentication, no breached-password API check, and no alerting on throttle spikes. Add them before any real deployment.
