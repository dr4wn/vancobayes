# VancoBayes site plan

Educational demo. Not for clinical use.

> Status: the landing page, calculator, printable dosing note, contact page and 404 are current. The signed-in home, auth and account pages were built, then removed by D-061 because no feature used accounts. Sections 4 and 5 are retained only as design history.

Current plan for the pages around the calculator: landing, contact and what to build after them. Current requirements are in
`docs/dhf/srs.md`; `docs/dhf/auth_design.md` and its retired requirements describe the removed account system. This file covers
content, layout and wording only. All numbers quoted come from `validation/report.md` (2026-12-23 run, N = 2000 per scenario).

## 0. What the research suggested (patterns, not looks)

| Source type | Pattern seen | What we take | What we skip |
|---|---|---|---|
| Commercial precision-dosing vendors | Hero + "request demo" CTA, four benefit tiles, testimonials, customer counts, awards, regulatory status in the footer, publications on a separate science page | Benefit tiles grounded in real features; a separate methods/evidence page; regulatory status stated plainly | Testimonials, logos, usage counters, outcome claims (we have none, and inventing them is off-limits) |
| Clinical calculator sites | Every tool has fixed tabs: when to use, how to use, pearls/pitfalls, evidence, who made it | Same skeleton for the landing FAQ and a later methods page: when to use, pitfalls, evidence, provenance | Ads, email capture |
| Developer/product landing pages | Specific hero ("what it does" in a few plain words), two CTAs (try it now + learn more), a real screenshot or working example, visible source link | Real screenshot of `/app`, "Open the calculator" + "See the validation", source link in header/footer | Star counts, "revolutionary" copy |
| Security guidance (historical account plan; NIST SP 800-63B rev. 4, OWASP cheat sheets) | Length over composition rules (15+ for password-only accounts), allow paste and password managers, generic responses for login/signup/reset | Password and error wording retained in section 5 as history | Composition rules, forced rotation, security questions |

Sources: OWASP Authentication and Forgot Password cheat sheets (cheatsheetseries.owasp.org), NIST SP 800-63B
(pages.nist.gov/800-63-4), RFC 9116 (security.txt), public homepages of two MIPD vendors, a calculator site's FAQ, Evil Martians'
study of 100 devtool landing pages. No brand names, visuals or copy are reused.

## 1. Site map and navigation

```
/                 Landing (public)
/app              Calculator (existing App.tsx)
/learn            Teaching mode (synthetic exercises, HTTP and Pages)
/contact          Contact (container deployment)
*                 Not found
```

The Pyodide Pages build hides contact because it has no server-side message handler (D-060).
The former account routes (`/login`, `/signup`, `/verify-email`, `/forgot-password`, `/reset-password`, `/home` and
`/account`) now resolve to the not-found page (D-061).

**Visual language to keep.** Inter, zinc neutrals, a single teal accent (`--accent`), 13-15 px UI text, bordered cards with
`rounded-lg`, small uppercase-free section titles, lucide icons, light/dark via `useTheme`. The amber disclaimer banner
(`Banner.tsx`) sits under the header on every page. Marketing pages get more whitespace and one larger heading size
(e.g. `text-3xl`/`text-4xl` hero) but no new colors, gradients or illustrations; the product screenshot is the visual.

**Header (desktop, >= 900 px)**, one row, sticky as today:
- Left: logo mark + "VancoBayes" (links to `/`).
- Center/right nav: `Calculator` (`/app`), `Teaching mode` (`/learn`), `How it works` (`/#how`), `Validation` (`/#evidence`), `Contact`.
- Right: theme toggle (existing button).
- On `/app` only, the existing toolbar (`Load sample patient`, `Model info`) stays, placed in a second row or right of the nav.
- Current page: `aria-current="page"` and an underline in `--accent`.

**Header (mobile, < 900 px):** logo, theme toggle, `Menu` button opening the existing `sheet.tsx` with the same links stacked.
On `/app` the sample/model buttons remain visible outside the menu, since they are the main actions there. Must pass REQ-050
(no horizontal overflow at 390 px).

**Footer** (all pages, small muted text, two or three short columns):
- Product: Calculator, How it works, Validation, Contact.
- Documentation (link to files in the source repository): Validation report, Model specification, Design history file, Roadmap.
- Project: Source code, version + short git SHA (from build env; ties to ROADMAP item 5), "Educational demo. Not for clinical use.
  Not a medical device; not cleared or approved by any regulator."
- Later: Privacy, Terms, Accessibility, security.txt (section 6).
- Note: the repository has no LICENSE file. Do not label the project "open source" until one is added.

## 2. Landing page (`/`)

Order: hero, who it is for, how it works, features, evidence, limitations, under the hood, FAQ, closing CTA.
Each section is a `<section aria-labelledby>`; one `<h1>`.

### 2.1 Hero

- Eyebrow (small, muted): "Educational demo · Bayesian therapeutic drug monitoring"
- Headline: **"Estimate vancomycin AUC24 from measured levels, and see how uncertain the estimate is."**
- Subhead: "VancoBayes updates a published population model (Goti et al. 2018) with a patient's doses and levels, then shows the
  individual AUC24 with a 90% interval, the concentration-time curve and candidate regimens ranked by probability of reaching
  AUC24 400-600. Built to learn and teach the method. Not for clinical use."
- Primary CTA (accent): **Open the calculator** → `/app`
- Secondary CTA (outline): **See how it was validated** → `#evidence`
- Visual: `docs/screenshots/results-stable-light.png` / `-dark.png` swapped with the theme (copy into `web/public/` or import),
  `alt="Calculator results for a synthetic patient: AUC24 579 mg·h/L with 90% interval 408-933, concentration-time chart and
  ranked regimen table"`. Mobile: crop to the KPI row + chart or use `mobile-results.png`.

### 2.2 Who it is for (one line of three chips or a short sentence)

"Pharmacy and medical students learning Bayesian dosing, pharmacists who want to see the method laid open, and engineers
reviewing how a SaMD-style project is documented." Plus: "Not for patients, and not for dosing real patients."

### 2.3 How it works (`id="how"`), three steps

1. **Enter the case.** Age, sex, weight, height, serum creatinine, dialysis status, the doses actually given and any measured
   levels with their draw times. Or load one of ten synthetic patients.
2. **The model updates.** The Goti 2018 two-compartment population model is the prior. A maximum a posteriori fit to the levels,
   refined by sampling-importance-resampling, gives individual clearance and volumes with their uncertainty.
3. **Read and explore.** Steady-state AUC24 with its 90% interval, the predicted curve against the observed levels, a loading-dose
   suggestion and up to 12 maintenance regimens ranked by probability of target attainment (PTA). An educational what-if panel
   can then compare no additional doses with a user-entered intermittent regimen over the next 24 and 48 hours.

### 2.4 Features (grid of 6 cards, icon + title + 1-2 lines; every claim maps to shipped code)

| Title | Copy | Grounding |
|---|---|---|
| Uncertainty, not a single number | Every estimate carries a 90% interval: AUC24, CL, V1, half-life. The chart shades the band around the posterior median and shows the prior for comparison. | `Results.tsx`, `ConcChart.tsx`, REQ-021/030 |
| Regimens ranked by PTA | Up to 12 intermittent regimens (250-3000 mg, q8h to q48h) with predicted AUC24, peak, trough and the probability AUC24/MIC lands in 400-600. | `RegimenTable.tsx`, REQ-022/023 |
| Warnings when inputs look wrong | Flags out-of-population weight or CrCl, levels drawn during an infusion, stale creatinine, dialysis/creatinine mismatch, poor fit and prior-only estimates. | REQ-005 to REQ-010 |
| Assumptions in the open | The model-info drawer lists every parameter with its source and marks unconfirmed values UNVERIFIED. Results can compare the documented 58.4 L and 55.9 L V1 assumptions on demand. | `ModelDrawer.tsx`, `V1Sensitivity.tsx`, REQ-027/033/067 |
| Ten synthetic cases | Explore renal function, body weight, delayed doses and different sampling schedules. | `api/samples.py` |
| Documented like a device | A mock design history file: intended use, IEC 62304 class, ISO 14971 hazard analysis, requirements traced to passing tests. | `docs/dhf/` |
| Traceable estimates | Every result shows the app version, build commit, canonical model-text and normalized-request hashes, and seed needed to identify the calculation. | `Results.tsx`, REQ-069 |
| Explicit what-if forecast | From a user-visible start time, compare no additional doses with a user-entered regimen. Both concentration curves and 24/48-hour interval AUCs carry 90% intervals; neither scenario is a dosing directive. | `ForecastPanel.tsx`, `ConcChart.tsx`, REQ-070 |
| Printable calculation record | Print the accepted patient inputs, dose and level history, assumptions, estimate, warnings, model citation and provenance with a permanent educational-use watermark. Stale or pending values are withheld. | `DosingNote.tsx`, REQ-071 |

### 2.5 Evidence (`id="evidence"`)

Heading: **"How close does it get? A simulation study."**

Intro: "2000 virtual adult patients per scenario were simulated from the model, given levels with realistic assay error, and
re-estimated by the app's own engine. Error is the estimated vs true steady-state AUC24."

| Levels used | Mean error (bias) | RMSE | Within ±20% of true | True value inside 90% interval |
|---|---|---|---|---|
| None (prior only) | +8.9% | 45.8% | 40.5% | 90.0% |
| 1 trough | +3.9% | 32.7% | 51.1% | 88.2% |
| Peak + trough | +2.9% | 30.7% | 53.6% | 87.5% |

Three callouts under the table (short):
- "One level cuts typical error from about 46% to 33%. A second level adds little (31%) with this model's residual error."
- "Timing errors matter more: levels recorded 60 minutes earlier than actually drawn raise bias to +29% and drop interval
  coverage to 67%." (stress scenario, report)
- "Entering a dialysis patient as not on dialysis shifts bias to -10.6% in that subgroup."

Caveat box (info tone, not small print): "**Read this before trusting the numbers.** The main figures use the same model to
generate and estimate the patients. A paired arm changed only population V1 from 58.4 L to 55.9 L and found a median AUC24
change of +0.3% (5th-95th percentile -1.4% to +2.4%). It does not test structural model error or establish which V1 is
correct. The study also does not validate the 24/48-hour forecasts or proposed-regimen projections. Real-world error will be
larger. Some parameters remain UNVERIFIED, and no clinical validation has been done."

Link: "Full report with subgroups and figures" → `validation/report.md` in the repo (later: the methods page).
Optional figure: `validation/figures/auc_scatter.png` with descriptive alt text.

### 2.6 Limitations (warn tone card, bulleted, plain)

Heading: **"What it cannot do"**
- Not a medical device; not cleared, approved or clinically validated. Do not use it to dose a real patient.
- One population model (adults, Goti 2018). Not for children, CRRT, peritoneal dialysis, ECMO, pregnancy, burns, cystic fibrosis
  or unstable renal function.
- Forecasts assume renal function and pharmacokinetics stay unchanged for 48 hours. They are model projections from the fitted
  posterior, not observed-outcome validation or dosing recommendations.
- Intermittent infusions only; no continuous infusion.
- Wrong dose or draw times produce plausible-looking wrong answers, and the poor-fit warning does not catch all of them.
- Levels below the assay limit are not modelled.

### 2.7 Under the hood (for engineers; compact two-column list)

"Python engine (numpy/scipy) behind a FastAPI service, React + TypeScript + Tailwind front end, Docker Compose. Unit, API and
Playwright tests with axe accessibility scans; a traceability matrix fails the build if any requirement lacks a passing test."
Link: "Read the source".

### 2.8 FAQ (native `<details>`/`<summary>`, no JS)

1. **Can I use this for a patient?** No. It is an educational demo: not a medical device, not clinically validated, and some
   model parameters are unverified. Use your institution's validated software and protocols.
2. **Why Bayesian instead of the two-level (Sawchuk-Zaske) equations?** The equations need two levels in the same interval and
   assume first-order elimination from those points. A Bayesian estimate combines a population model with however many levels
   you have, including one trough or none, and reports how uncertain the result is. The 2020 vancomycin consensus guideline
   prefers Bayesian software for AUC dosing.
3. **Which model does it use and what is unverified?** Goti et al. 2018, a two-compartment model with creatinine clearance and
   dialysis as covariates. The original full text was not accessible, so parameters were cross-checked against publications
   that reproduce it. The CrCl weight basis, CrCl handling in hemodialysis, the creatinine floor boundary and the variability
   conversion could not be confirmed; the model-info drawer marks them UNVERIFIED.
4. **How accurate is it?** In simulation with the model assumed correct, typical AUC24 error is about 31-33% (RMSE) with one or
   two levels and about 46% with none. Real-world accuracy is unknown and will be worse. See the evidence section.
5. **Do I need an account?** No. VancoBayes has no accounts. The calculator never saves what you enter.
6. **Where does my data go?** The container deployment sends calculator inputs to the API; the public demo computes in the
   browser. Neither stores calculator inputs or results. Do not enter real patient information anywhere on this site.

### 2.9 Closing CTA

"Try it on a synthetic patient." [Open the calculator] · "Questions or found a bug?" [Contact]

## 3. Contact page (`/contact`)

**Purpose line:** "Questions about the method, bug reports, feedback on the documentation, or anything about the project."

**Warning, above the form (warn tone, `role="note"`):** "Do not include patient information. This site cannot answer clinical
questions or give dosing advice for a real patient. For a patient, contact your pharmacy or the treating team."

**Fields** (labels visible, not placeholders; `autocomplete` set):
| Field | Rules | Notes |
|---|---|---|
| Name | required, <= 120 | `autocomplete="name"` |
| Email | required, <= 254 | `type="email"`, `autocomplete="email"`; "Used only to reply." |
| Message | required, 10-5000 | live counter "x / 5000"; hint "For bugs, include what you entered (synthetic data only) and what you expected." |
| website | honeypot | visually hidden, `tabIndex={-1}`, `autocomplete="off"`, `aria-hidden`; never labelled for users |

Submit button: **Send message** (accent). While sending: disabled, "Sending…".

**After submit (202):** replace the form with a confirmation panel and move focus to it: "**Message sent.** Thanks. Replies come
from a person, when time allows; there is no guaranteed response time. If you do not hear back, the message was still received."
Plus link "Back to the calculator". Same panel for honeypot hits (server returns 202 either way).

**Errors:** 422 → field-level messages plus the existing `ErrorSummary` pattern; 429 → "Too many messages from this connection.
Please try again later." Network failure → keep all typed text, "Could not send. Check your connection and try again."
Submitted text is never rendered as HTML (REQ-053).

Contact messages are retained for 180 days and capped at 5000 rows (D-058). No SLA is promised.

## 4. Signed-in home (`/home`) (historical; removed by D-061)

This page no longer exists. The content below records the retired design.

Heading: "Welcome, {display_name || email}". Subline: "Your account is for this educational demo only."

**Layout:** two columns on desktop (actions left, account card right), single column on mobile.

- **Quick actions** (3 large cards): Open the calculator · Load a sample patient (three featured shortcuts: stable, AKI, hemodialysis;
  needs a small `/app?sample=<id>` deep link, see section 6) · Model assumptions (opens the model-info drawer on `/app`).
- **Learn the method** (link list, each with one line): How Bayesian dosing works (`/#how`, later the methods page) · Validation
  report · Model specification · Hazard analysis ("what errors the tool cannot catch") · Later: teaching mode cases.
- **Account card:**
  - Email + "Verified" badge (always true here, since unverified accounts cannot sign in).
  - Member since `created_at` (local date).
  - Signed in: `last_login_at` (local date and time). If the API updates this at the current login, label it "This session
    started"; a "previous sign-in" value needs a backend field (`previous_login_at`), listed in section 6.
  - Active sessions: n, with "Sign out other sessions" → `/account#sessions` when n > 1.
  - "You will be signed out after 60 minutes of inactivity, and after 12 hours at most."
  - Link: Account settings.

**Must NOT be stored or shown:** no patient data of any kind, no calculator inputs or results tied to the account, no free-text
notes, no uploaded files, no IP addresses or user agents shown to the user (audit log stays server-side). If saved scenarios are
added later, they are synthetic only (section 6).

## 5. Auth pages UX (historical; removed by D-061)

These pages and account settings no longer exist. The content below records the retired design.

**Shared rules**
- Single centered card (max-w ~400 px) under the shared header; page title in `document.title`, e.g. "Sign in · VancoBayes".
- Visible labels, `autocomplete` (`email`/`username`, `current-password`, `new-password`), paste allowed, show/hide password
  toggle (button with `aria-pressed`), no CAPTCHAs, no composition rules.
- Errors: server message in a `role="alert"` summary at the top of the card, focused; field errors linked by `aria-describedby`.
- Buttons show progress text and stay disabled while a request is in flight (stops double submits).
- Every message about whether an account exists is generic (REQ-055). The only exception the contract allows is the
  unverified-email message, which requires the correct password.
- `429` everywhere: "Too many attempts. Try again in {minutes} minutes." (from `Retry-After`; omit the number if absent.)

**Password guidance** (sign up, reset, change), shown before the user types, not as an error:
> Use at least 15 characters. A passphrase of four or five unrelated words is easy to remember and hard to guess, for example
> "copper lantern tidal orbit". Spaces and any characters are fine. A password manager works too.

Live counter "12 / 15 characters minimum" that turns to a check at 15. Server-side 422 messages to map:
"This password is too common. Choose a different one." · "Your password cannot contain your email name." · "Password must be
15 to 256 characters." No strength meter with colors that implies symbols are needed.

| Page | Content | Success | Failure wording |
|---|---|---|---|
| Sign in `/login` | Email, password, `Sign in`; links "Forgot password?" and "Create an account" | Go to `next` if it is a same-origin path, else `/home` | 401: "Incorrect email or password." · 403 `email_unverified`: "Verify your email before signing in." + `Resend verification email` button · 429 as above |
| Sign up `/signup` | Email, display name (optional, "Shown only to you"), password + guidance, `Create account`; one line: "Educational demo. Your account holds only your email and sign-in records." | "**Check your email.** If this address can be used for an account, we sent a link to verify it. The link expires in 24 hours." + `Resend email` (disabled 60 s after each send) | 422 field messages only. Never "email already registered". (Backend option: email the existing owner "someone tried to sign up with your address".) |
| Verify `/verify-email?token=` | "Verifying…" then result; token stripped from URL | "**Email verified.** You can now sign in." + `Sign in` | 400: "This link is invalid or has expired." + email field + `Send a new link` |
| Forgot `/forgot-password` | Email, `Send reset link` | "If an account exists for that address, we sent a link to reset the password. It expires in 30 minutes. Check spam if it does not arrive." | 422 malformed email only |
| Reset `/reset-password?token=` | New password + guidance, `Set new password`; token stripped from URL | "**Password changed.** You have been signed out everywhere. Sign in with your new password." | 400: "This reset link is invalid or has expired." + link to request a new one · 422 password messages |
| Account `/account` | Sections below | | |

**Account settings (`/account`)**, stacked cards:
1. **Profile:** email (read-only), display name (read-only until an update endpoint exists).
2. **Change password:** current password, new password + guidance, `Change password`. Note: "Other devices will be signed out."
   Success: "Password changed. Other sessions were signed out." 401: "Current password is incorrect."
3. **Sessions (`id="sessions"`):** "You are signed in on {n} device(s)." `Sign out other sessions` → "Signed out of {revoked}
   other session(s)." Plus `Sign out` of this device.
4. **Delete account** (danger border, at the bottom): explains what is deleted (email, display name, sessions; audit records
   kept as described in the privacy notice), password field, checkbox "I understand this cannot be undone", `Delete account`
   (danger). Success: signed out, redirected to `/` with a one-time notice "Your account was deleted." 401: "Password is incorrect."

## 6. What to build next

Effort: S = hours, M = a day or two, L = several days. "ROADMAP" refers to item numbers in `docs/ROADMAP.md`.

### Now

| Item | Why | Effort | ROADMAP |
|---|---|---|---|
| Privacy notice `/privacy` | Contact collects sender details, message text and IP; users need to know what, why, retention and deletion | S | 13 (DHF, cybersecurity) |
| Terms of use `/terms` | Plain-language version of `intended_use.md` section 0: educational only, no warranty, no clinical use | S | 13 |
| `/.well-known/security.txt` | RFC 9116 `Contact` + `Expires`; gives the public service a security-reporting path | S | 6, 13 |
| Accessibility statement `/accessibility` | Records what is tested (axe, keyboard, 390 px) and known gaps; how to report a barrier via contact | S | Tier 0 phone-width fix, REQ-050 |
| LICENSE file decision | Needed before the footer can call the project "open source"; source links may still be shown | S | none |

### Next

| Item | Why | Effort | ROADMAP |
|---|---|---|---|
| Methods page `/methods` | Renders model spec, estimation method and the validation summary on-site, using the calculator-site skeleton: when to use, pitfalls, evidence, provenance | M | 2, 3, 4 |
| Changelog / version page `/changelog` | Shows what changed and which engine/model version produced a result | S-M | 5, Tier 3 release workflow |

**Completed 2026-12-24:** Teaching mode (D-069, REQ-072) lets learners compare a source record with a calculator entry,
choose the mismatched field and reveal its effect on steady-state AUC24. Each case starts with a fresh answer.

**Completed 2026-12-24:** the printable dosing note from this list shipped under D-068 and REQ-071. The bundled stable case fits one A4 page; longer histories paginate rather than omit inputs or warnings.

### Later

| Item | Why | Effort | ROADMAP |
|---|---|---|---|
| Broader assumption-sensitivity panel | Extends the shipped V1 comparison to omega convention, CrCl weight basis and HD handling | M | Follow-up to 2 |
| External-data check page | Feasibility comparison on open real-world data, clearly labelled | L | 9 |
| Design history file browser `/dhf` | Renders `docs/dhf/` with traceability links for reviewers | M | 13 |

**Not recommended:** testimonials, user counts, newsletter, blog, analytics trackers (none are used; adding them would change
the privacy scope), chat widgets, "book a demo".
