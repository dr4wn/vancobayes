# Accounts, contact and site pages: design contract

Document ID: DHF-SDD-AUTH-001 · Version 0.4 · Date 2026-12-14 · Status: retired 2026-12-19 (D-061)

> Retired: user accounts were removed by D-061 in `DECISIONS.md`; the account sections below describe code that now exists only in git history at commit 9c0c34b, while the landing, calculator, contact and 404 routes remain current.

Mock design history file for an educational portfolio project. Educational demo. Not for clinical use.

This is the contract between backend and frontend. `api/openapi.yaml` is the machine-readable source of truth once updated; if the two disagree, fix one of them. Requirements: REQ-051 to REQ-064 in `srs.md`.

## Routes (frontend, client-side routing; nginx already falls back to `index.html`)

| Path | Page | Access |
|---|---|---|
| `/` | Landing | public |
| `/app` | Calculator (existing `App.tsx`) | public |
| `/contact` | Contact form | public |
| `/login` | Sign in (`?next=/same/origin/path` optional) | public; signed-in users go to `/home` |
| `/signup` | Create account | public |
| `/verify-email?token=` | Strips token from URL, asks for the sign-up password, then verifies | public |
| `/forgot-password` | Request reset email | public |
| `/reset-password?token=` | Set new password, then strips token from URL | public |
| `/home` | Signed-in home: account status, quick links | signed in |
| `/account` | Change password, sign out other sessions, delete account | signed in |
| anything else | Not found | public |

Layout: shared header (navigation + existing disclaimer banner) and footer; the layout renders `<main id="main" tabIndex={-1}>`, pages render content only (no `<main>`). Focus moves to `<main>` and `document.title` changes on navigation.

## API (all JSON; error bodies keep the existing shape `{"detail": ..., "disclaimer": "Educational demo. Not for clinical use."}`; 422 `detail` is the FastAPI list of `{loc, msg, type}`)

Every POST to `/api/auth/*` and `/api/contact` must send header `X-Requested-With: fetch`; the server also rejects cross-site `Origin` / `Sec-Fetch-Site`. The browser sends the session cookie automatically (`credentials: 'same-origin'`). No tokens in localStorage.

| Method, path | Body | Success | Failure |
|---|---|---|---|
| POST `/api/auth/signup` | `{email, password, display_name?}` | 202 `{message}`, identical whether or not email exists | 422 (malformed email, weak password), 429 |
| POST `/api/auth/resend-verification` | `{email}` | 202 `{message}` (generic) | 422, 429 |
| POST `/api/auth/verify-email` | `{token, password}` (v0.3: password given at sign-up) | 200 `{message}` | 400 `{detail: "This link is invalid or has expired."}` (also for a wrong password; token stays usable, burnt after 5 wrong passwords) |
| POST `/api/auth/login` | `{email, password}` | 200 `{user}` + session cookie | 401 `{detail: "Incorrect email or password."}`; 403 `{detail, code: "email_unverified"}` only when the password is correct; 429 with `Retry-After` |
| POST `/api/auth/logout` | none | 204, cookie cleared | 204 even if not signed in |
| GET `/api/auth/me` | none | 200 `{user}` | 401 |
| POST `/api/auth/forgot-password` | `{email}` | 202 `{message}` (generic) | 422, 429 |
| POST `/api/auth/reset-password` | `{token, password}` | 200 `{message}`; all sessions revoked | 400 invalid/expired token, 422 weak password |
| POST `/api/auth/change-password` | `{current_password, new_password}` | 200 `{message}`; other sessions revoked | 401 wrong current password, 422 |
| POST `/api/auth/logout-others` | none | 200 `{revoked: n}` | 401 |
| POST `/api/auth/delete-account` | `{password}` | 204, cookie cleared | 401 wrong password |
| POST `/api/contact` | `{name, email, message, website}` (`website` is a honeypot, must be empty) | 202 `{message}` (also for honeypot hits) | 422, 429 |

`user` = `{email, display_name, email_verified, created_at, last_login_at, active_sessions}` (ISO 8601 UTC strings; no internal ids, no hashes).

Field limits: email <= 254 chars, normalized to lowercase; display_name <= 80; password 15-256 characters, not on the common-password blocklist, not containing the email local part; contact name <= 120, message 10-5000.

## Server behaviour

- Storage: SQLite via stdlib `sqlite3`, parameterized queries only, path from `VANCOBAYES_DB` (default `./data/vancobayes.db`; Docker uses a named volume).
- Passwords: Argon2id (`argon2-cffi`), rehash on login if parameters change; dummy verify for unknown emails so timing does not reveal accounts.
- Session: cookie `__Host-vb_session` (`vb_session` when `VANCOBAYES_COOKIE_SECURE=0`; v0.3), 32 random bytes, HttpOnly, Secure (env `VANCOBAYES_COOKIE_SECURE`, default on; browsers accept Secure cookies on `http://localhost`), SameSite=Lax, Path=/; server stores SHA-256 of the token; idle timeout 60 min (sliding), absolute 12 h; fresh token at login.
- Email: links built from `VANCOBAYES_PUBLIC_URL` (default `http://localhost:8080`), never from the Host header. Transport: SMTP if `VANCOBAYES_SMTP_*` set; otherwise, if `VANCOBAYES_MAIL_OUTBOX` is set, each message is written as a JSON file there (`{to, subject, text, sent_at}`), used by e2e tests and local demos; console delivery only with `VANCOBAYES_MAIL_CONSOLE=1`.
- Throttling: per normalized email (stored, applies to unknown emails too) and per client IP; client IP comes from nginx's `X-Real-IP` only when the request arrives from the trusted proxy.
- Audit log table for signup, verify, login success/failure, logout, reset, password change, deletion (no secrets).

## Backend implementation notes (v0.2, binding; clarifies v0.1, no endpoint or shape changes)

- Exact error bodies (all also carry `disclaimer`): 401 login `Incorrect email or password.`; 401 no session `Not signed in.`; 401 wrong current password on change-password / delete-account `Current password is incorrect.`; 400 token `This link is invalid or has expired.`; 403 CSRF `Cross-site request rejected.`; 403 login `{detail, code: "email_unverified"}`; 429 API `Too many attempts. Try again later.` with `Retry-After` (seconds); 429 nginx `Too many requests, retry shortly` (no `Retry-After`). Password policy failures are 422 with `type: "password_policy"` and `loc: ["body", "password"]` (or `"new_password"`).
- Cross-site check (v0.3): `X-Requested-With: fetch` required, and at least one of `Origin` / `Sec-Fetch-Site` must be present; every one present must be same-origin (`Sec-Fetch-Site` exactly `same-origin`; `Origin` equal to the `VANCOBAYES_PUBLIC_URL` origin or with the same host:port as the request `Host`; nginx forwards `$http_host`, Vite uses `changeOrigin: false`). Browsers send these automatically; non-browser clients must send `Origin`. The check runs before body validation. The API has no CORS middleware at all (browsers reach it same-origin only), and trailing slashes are 404, never redirected.
- Throttles (API, sliding windows in SQLite; v0.3): login 10 failures per (email, client IP) pair per 15 min, 30 per client IP per 15 min, and 50 per email from all IPs per hour, with that email-wide lock lasting at most 15 min after its newest failure (then one attempt passes and re-arms it). In-flight attempts count, successful sign-ins are given back, unknown emails behave identically, a locked bucket refuses even the correct password. One IP can reach at most 40 failures per email per hour, so it cannot trigger the email-wide lock. change-password and delete-account share the login buckets for the current password. Signup 30, resend 10, forgot 10 per IP per hour (429). Mail (v0.4): per canonical inbox (`+tag` removed for every domain; dots removed and googlemail.com folded into gmail.com) at most 3 per hour from one client IP and 10 per hour in total, across signup, resend and forgot, enforced silently (same 202, no mail), so one IP flooding aliases cannot starve the owner of verify or reset mail (RT4-1); accounts stay keyed on the exact normalized address. verify-email: 5 wrong passwords per token, then the token is burnt. Contact: 5 per IP per hour, honeypot hits included. nginx in front: 5 r/min burst 10 per IP for login/signup/forgot/reset/resend/verify (trailing slash included), 60 r/min burst 30 for other `/api/auth/`, 5 r/min burst 5 for `/api/contact`.
- Client IP (v0.3): TCP peer (uvicorn must run with `--no-proxy-headers`; every documented command does); `X-Real-IP` is used only when the peer is in `VANCOBAYES_TRUSTED_PROXIES` (comma-separated CIDRs, default empty = trust nobody, fail closed). Compose puts the api on an internal network shared only with nginx and trusts only nginx's fixed address there; CI e2e trusts `127.0.0.1/32` (test only, for per-test client IPs through the Vite proxy). nginx overwrites `X-Real-IP` and `X-Forwarded-For` with `$remote_addr`.
- Pre-hijacking (v0.3): every verification token is bound to a password hash: the one given with that sign-up, or for resend the account's current one. verify-email requires that password; only on a match is the email marked verified, that hash made the account password, and every pending verification token of the account deleted. A mismatch returns the bad-link 400 and does not consume the token. So a link from someone else's sign-up (attacker first, victim first, or a lone unsolicited sign-up) can never be activated without the attacker's password; a victim who receives an unsolicited link simply signs up again, which mails a link bound to their own password. Signup for an existing unverified account also replaces its current password (used only for the 403 `email_unverified` hint at login). Signup for a verified account mails a notice instead. Responses are identical in all cases; every branch computes an Argon2id hash.
- Password policy: raw input at most 1024 characters (schema, before any hashing), then NFKC, then 15-256 characters; rejected if it contains Unicode control or format characters (Cc, Cf; v0.3); rejected if on the blocklist (`api/common_passwords.txt`, SecLists, MIT) verbatim, padded with digits/symbols, or a repeated listed word, each also checked with all whitespace removed (v0.3); if it has fewer than 5 distinct characters or is a keyboard/alphabet/digit run; if it contains the email local part (3+ characters) or "vancobayes" (case-insensitive). Login, verify-email and current-password checks normalize with NFKC but apply no policy.
- Reset: the policy is checked before the token is consumed (a 422 leaves the link usable); success marks the email verified, revokes all sessions, deletes all tokens, clears the email's login throttle and mails a "password changed" notice. Change-password also mails that notice and deletes pending reset tokens.
- Session cookie: `__Host-vb_session` (Secure, Path=/, no Domain), `Max-Age=43200`; logout, reset and delete-account clear it. A session cookie presented at login is revoked. `user.display_name` is `""` when not set (never null); `user.last_login_at` is the time of the current sign-in.
- Mail transport precedence: SMTP (`VANCOBAYES_SMTP_HOST`, `_PORT` default 587 with mandatory STARTTLS, 465 implicit TLS, `_USER`, `_PASSWORD`, `_FROM`) > outbox (`VANCOBAYES_MAIL_OUTBOX`; files `<UTC timestamp>-<uuid>.json` with `{to, subject, text, sent_at}`, renamed in atomically) > console (`VANCOBAYES_MAIL_CONSOLE=1`, prints to stdout, not logging). With none, mail is dropped with a warning that names only the subject. Docker compose (v0.3) uses the outbox at `/data/outbox` in the `vbdata` volume; `scripts/demo_mail.sh` prints the latest links. Console delivery is opt-in only.
- Other env: `VANCOBAYES_DB` (default `./data/vancobayes.db`, Docker `/data/vancobayes.db` on volume `vbdata`), `VANCOBAYES_COOKIE_SECURE` (default `1`), `VANCOBAYES_PUBLIC_URL` (default `http://localhost:8080`; CI e2e `http://localhost:4173`).
- Retention (v0.3): `purge()` runs at most every 5 minutes on signup, login and contact. It drops expired sessions and tokens, throttle rows older than 24 h, audit rows older than 90 days and contact messages older than 180 days, then caps `contact_messages` at 5000 rows and `audit` at 5000 rows of unauthenticated events (failures, signups, reset requests), oldest first. Events that needed a valid password, session or emailed token (login, logout, verify_email, password_reset, password_change, logout_others, account_deleted) have their own 50000-row cap, so a flood of failures cannot purge them (v0.4, RT4-2). Expiry is always enforced on lookup regardless.
- Hashing load (v0.3): Argon2id m=19 MiB, t=3, p=1 (above the OWASP minimum m=19 MiB, t=2, p=1), at most 2 concurrent hashes and 4 waiters per process; a request beyond that, or one that cannot get a slot within 0.5 s, gets 503 `{detail: "Server busy, please retry shortly."}` with `Retry-After: 2` (login throttle hits are given back), so hash floods cannot occupy the threadpool shared with `/api/estimate`.
