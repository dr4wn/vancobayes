# VancoBayes independent verification report

**Educational demo. Not for clinical use.**

- Date: 2026-12-12 (audit run 03:25-03:45 UTC)
- Commit audited: `48a7f1b` ("Test low-ESS SIR fallback"). HEAD moved from `1e4f47a` to `48a7f1b` while the audit was running. All results below are for `48a7f1b`.
- Live stack: `docker compose` (web at http://localhost:8080, API behind nginx `/api`).
- Scope: hand calculations (1-cmt AUC, Cockcroft-Gault), parameter provenance against published secondary sources, adversarial API and UI inputs, every risk control in the hazard table, 8+ traceability links, claims in README/DECISIONS/SRS/validation report, engineering checks.
- Verifier: independent. Only this file was written. Scratch scripts and screenshots are in `/tmp/claude-0/s/319980856661/scratchpad/verifier/` (screenshots in `shots/`).

## Summary of findings

| ID | Severity | Area | Finding | Evidence |
|---|---|---|---|---|
| V-01 | major | UI / HZ-13 / REQ-033 | The live model drawer shows **zero** UNVERIFIED badges. Every parameter and IIV row reads "verified", including the ω² values the model file itself lists as UNVERIFIED (`omega.*.omega2_log`). The e2e test passes vacuously: it expects 0 badges because every `verified` flag is true. The Vitest test passes only because it uses synthetic fixture keys (`dial_cl`, `verified:false`). | §5.3; `web/e2e/model.spec.ts:13-17`; `web/src/__fixtures__/model.json:56,87`; `api/app.py:44-48` |
| V-02 | major | Input validation / HZ-06 | A double-charted dose 5 min after the previous one is accepted silently. The reported current regimen becomes "1250 mg **q0.5h**" with AUC24 13,321 mg·h/L and trough 555 mg/L. No warning of any kind is raised. Duplicate detection catches only exactly equal timestamps, and overlapping infusions are never flagged. | §3, A-27; `api/schemas.py:199-205`; `vancobayes/service.py:113` |
| V-03 | major | Numerical / HZ-14 | When the posterior is degenerate (MAP pinned at the ±5 SD bound, SIR ESS 1-2), the app still ranks regimens. It shows a narrow 90% interval and PTA 0.79-0.80 for 250 mg q24h, and V1 = 1.9 L for an 82 kg adult. All 6-7 warnings are severity "warning", and the engine never emits "critical", so this output is styled the same as a routine caution. | §3, A-15 and UI-3; `vancobayes/service.py:300-310`, `vancobayes/regimen.py:226` |
| V-04 | minor | API / REQ-002, REQ-026 | `NaN`, `Infinity` or `-Infinity` in the JSON body returns HTTP 500 with plain text "Internal Server Error" instead of 422. The 422 body echoes the non-finite `input`, and that value cannot be JSON-serialized. This defeats the stated intent at `api/schemas.py:107` ("negated so NaN fails too"). No test covers it. | §3, A-17..A-19; API log `ValueError: Out of range float values are not JSON compliant: -inf` |
| V-05 | minor | API | `options.seed = -1` is valid under the contract (`openapi.yaml:122`, `type: integer`, no minimum) but returns 500 (`np.random.default_rng` raises). | §3, A-30; `vancobayes/estimation.py:139` |
| V-06 | minor | DHF consistency | The DHF is stale against HEAD. `tests/engine/test_numerical.py::test_low_ess_falls_back_to_laplace_with_issue` exists, yet HA NI-03, HZ-14 and the residual-risk table say the ESS fallback is untested. The traceability matrix (built from stale `reports/pytest-junit.xml`, which has no `low_ess` entry) omits it. `soup.md:62` says the engine "does not check `success`", but `estimation.py:158` does. `iec62304_classification.md:96` says non-convergence is untested, but `test_non_convergence_reported` exists. `device_determination.md` F2 still says "Laplace-approximation uncertainty", although SIR has replaced it. | §4.3 |
| V-07 | minor | DHF / HZ-06, HZ-07, NI-02, NI-12 | The hazard-analysis "re-probed" numbers cannot be reproduced at v0.3. They predate the SIR change: baseline 557 vs 579 now, 3 h early 774 vs 827, x2 727 vs 772, x3 950 vs 1026, µmol 437 vs 471, HD+SCr 3 2112 vs 1896. The qualitative conclusions still hold. | §4.2 |
| V-08 | minor | Test adequacy / HZ-01, REQ-043 | `test_loading_dose_not_flagged_as_typo` does not exercise the loading-dose exemption. The HD sample has a 2000 mg load against 1000 mg maintenance, a ratio of 2, below the 4x threshold, so the test passes with or without `skip` in `service.py:292`. | §4.1 |
| V-09 | minor | SRS / IU / traceability | REQ-008 and DHF-IU-001 §4 say `outside_population` fires for age and SCr. Neither can fire: the accepted age range 18-100 lies inside the studied 17-101, and `studied_population.scr_mg_dl` is null. The tests cover only weight and CrCl, yet the matrix marks REQ-008 PASS. HA NI-06 admits the gap, but the SRS and IU still claim the control. | §4.4 |
| V-10 | minor | REQ-001 / IU §0 | "Every API response body that is a JSON object from `/api/estimate` includes `disclaimer`" is false. 422 bodies (`{"detail":[...]}`) and the 500 body (`{"detail":"Internal error..."}`) have no disclaimer. | §3 |
| V-11 | minor | Warnings | `input_check` dose warnings use the index in the chronologically sorted array, not the request index. With doses reversed and the typo at request index 0, the warning reads "Dose 5 (125 mg)" with field `doses.4.dose_mg`. | §3, A-41; `vancobayes/service.py:292-299` |
| V-12 | minor | Recommendations | Nothing warns when no regimen can reach the target. With MIC 4, the best PTA is 6%, the top row carries both `high_daily_dose` and `high_trough`, and `warnings == []`. | §3, A-37 and UI-4 |
| V-13 | minor | Model provenance | V1 = 58.4 is labeled `verified: true`. Song 2026 attributes Vc **55.9** to five separate software implementations (DoseMe, TDMx, vancovanco, ID-ODS and one more), and the content of the 2019 erratum is unknown. The spec's "single outlier source" understates the conflict. | §2 |
| V-14 | info | HZ-01 residual | The residual rating "S4/P1/A" is optimistic. A typo in a single-dose history (125 for 1250) raises no `input_check` (only `poor_fit` fired, because of the level). A first-dose typo in a history of 3 or more doses is exempt. Both are partly documented. | §3, A-39, A-40 |
| V-15 | info | Validation report | Target-classification accuracy in the HD stress rows (94.5% in both) carries no information: only 17/385 HD patients have a true AUC in 400-600. Overall, 65.6% of true AUCs are above 600, which inflates the classification accuracy. | §5.2 |
| V-16 | info | UI | Typing `1e999` into a dose cell gives the message "Required" (the browser returns an empty value). Safe, but misleading. | UI-5 |
| V-17 | info | CrCl | The "ideal" basis uses IBW even when IBW is above TBW (female, 140 cm, 45 kg: weight used 45.5 kg). Common practice uses min(TBW, IBW). The behavior is consistent with REQ-011, so this is a design note only. | §1b |
| V-18 | info | Environment | The validation study ran on Python 3.13.18, while D-029, CI and Docker use 3.12. | `validation/report.md` header |

Counts: critical 0, major 3, minor 10, info 5.

---

## 1. Hand calculations

### 1a. One-compartment steady-state AUC24

Regimen: 1000 mg q12h, 1 h infusion, CL 4 L/h, V 50 L.

By hand: daily dose = 1000 × 24/12 = 2000 mg; AUC24,ss = 2000 / 4 = **500 mg·h/L**.

Engine checks (`/tmp/claude-0/s/319980856661/scratchpad/verifier/hand1.py`):

| Check | Result |
|---|---|
| `conc_1cmt` with 40 doses (480 h; k = 0.08 h⁻¹, t½ 8.7 h), trapezoid over 456-480 h (240,001 points) | 500.0000 |
| My own closed-form 1-cmt steady-state curve, integrated with `quad` (independent of `pk.py`) | 500.0000 |
| `vancobayes.pk.auc24_ss(1000, 12, 4)` | 500.0 |
| Point check: engine C at 468.5 h vs my closed form at 0.5 h into the interval | 22.21523 vs 22.21523 |
| Point check: trough | 12.91916 vs 12.91916 |
| 2-cmt `ss_conc_2cmt` (CL 4, V1 50, Q 6.5, V2 38.4) over 24 h | 500.0000 |
| Spec worked values, typical patient (`macro_constants(4.5, 58.4, 6.5, 38.4)`) | α 0.31640, β 0.04122, matching `pk_model_spec.md` §2 |

API current-regimen AUC against dose / CL (all three samples, live):

| Sample | Daily dose | AUC24 median (API) | daily / CL median | daily / CL MAP |
|---|---|---|---|---|
| stable | 2500 | 579.18368 | 579.18365 | 544.16 |
| aki | 2000 | 1398.5554 | 1398.5553 | 1376.44 |
| hemodialysis | 500 | 873.2073 | 873.2073 | 794.14 |

The p05/p95 of AUC equal daily/CL p95/p05 to 7 significant figures.

- The tiny median difference is expected. With n = 1000 samples, `np.percentile` takes the median as the mean of the two middle values, and mean(1/x) ≠ 1/mean(x).
- The 6-10% gap from the MAP is also expected. The CL posterior is skewed, the MAP is its mode in eta, and the reported value is the posterior median (D-033).

**OK.**

### 1b. Cockcroft-Gault: 70 y female, 60 kg, 160 cm, SCr 1.2

By hand:

- Height 160 cm = 62.992 in, so 2.992 in over 60. IBW (Devine) = 45.5 + 2.3 × 2.992 = **52.382 kg**.
- AdjBW = 52.382 + 0.4 × (60 − 52.382) = **55.429 kg**.
- CG actual = (140−70) × 60 / (72 × 1.2) × 0.85 = 4200 / 86.4 × 0.85 = 48.611 × 0.85 = **41.319 mL/min**.
- CG ideal = 70 × 52.382 / 86.4 × 0.85 = **36.073**.
- CG adjusted = 70 × 55.429 / 86.4 × 0.85 = **38.172**.
- Typical CL (actual basis) = 4.5 × (41.319/120)^0.8. ln 0.34433 = −1.06615; × 0.8 = −0.85292; exp = 0.42617; × 4.5 = **1.9178 L/h**.

API output (live, `t1b.py`): crcl_ml_min 41.3194 / 36.0732 / 38.1717; ibw 52.3819; adjbw 55.4291; typical CL 1.9177 (actual). **Match.**

Floor and cap behavior against `pk_model_spec.md` §9 (order: floor at age ≥ 65 → CG → cap at 150):

| Input | Raw CG | Model CrCl | Expected | Result |
|---|---|---|---|---|
| 70 y F, SCr 0.7 | 70.83 | 49.58 (SCr → 1.0), `crcl_capped` info | floor | OK |
| 65 y F, SCr 0.8 | 66.41 | 53.13 (floored, ≥ boundary) | floor (≥ 65) | OK |
| 64.99 y F, SCr 0.8 | 66.42 | 66.42 | no floor | OK |
| 25 y M, 80 kg, SCr 0.6 | 212.96 | 150.0, info "capped at 150" | cap | OK |
| 65 y M, 120 kg, SCr 0.5 | 250.0 | 125.0 (floor applied first, so no cap) | floor then cap | OK |

Note: the age boundary (≥ vs >) is correctly flagged UNVERIFIED (Mena says > 65). See V-17 for the IBW > TBW case.

## 2. Parameter spot-check against published sources

The primary paper (PMID 29470227) has no PMC full text. The 2019 erratum (PMID 31306395, doi:10.1097/FTD.0000000000000666) has "[Abstract not available]" on PubMed, so its content could not be checked. According to PubMed, the primary abstract confirms a 2-compartment model, IIV on CL, Vc and Vp, and final covariates CrCl→CL and HD→CL and Vc.

I opened four of the spec's secondary sources in full text via PubMed Central:

- Oda 2023: [doi:10.1111/cts.13626](https://doi.org/10.1111/cts.13626), PMC10651648
- Mena 2023: [doi:10.3390/antibiotics12020301](https://doi.org/10.3390/antibiotics12020301), PMC9952184
- Relouw 2026: [doi:10.1002/psp4.70313](https://doi.org/10.1002/psp4.70313), PMC13733365
- Song 2026: [doi:10.1002/prp2.70218](https://doi.org/10.1002/prp2.70218), PMC12859171

| Parameter | Code (`model_goti2018.json`) | Source value and location | Match | Label honest? |
|---|---|---|---|---|
| CL typical | 4.5 L/h | Oda 2023 Table 2 "CL = 4.5 × (Ccr/120)^0.8 [39.8%]"; Mena 2023 Table 2 θ1 = 4.5; Relouw 2026 Table 2 θ1 = 4.5 | yes | yes (secondary) |
| CL CrCl exponent | 0.8 (ref 120 mL/min) | Oda T2; Mena T2 θ2 = 0.8; Relouw T2 θ2 = 0.8 | yes | yes |
| V1 typical | 58.4 L × (WT/70) | Oda T2 "58.4 × (BW/70) [81.6%]"; Mena T2 θ4 = 58.4 (TBW); Relouw T2 θ3 = 58.4. **Song 2026 (software table) gives "Vc = 55.9 × (BW/70) × 0.5" for DoseMe, TDMx, vancovanco, ID-ODS and one more tool** | yes for 3 of 4 | partly (V-13) |
| Q / V2 | 6.5 L/h / 38.4 L | Oda T2 "Q 6.5 [Fixed]", "V2 38.4 [57.1%]"; Mena T2; Relouw T2 | yes | yes |
| IIV CL (%CV) | 39.8 (ω² 0.14704 = ln(1+0.398²)) | Oda T2 [39.8%]; Mena T2 ωCl 39.8; Relouw T2 39.8 %CV | yes for the CV. The ln(CV²+1) conversion is unverified, as flagged | CV yes; ω² shown as "verified" in UI (V-01) |
| Residual | 22.7% prop + 3.4 mg/L | Oda T2 "22.7% (proportional) + 3.4 mg/L"; Relouw T2 "ADD 3.4, PROP 22.7 %CV"; Mena T2 "σ1 = 5.13, σ2 = 3.4 (SD mg/L)" (ambiguous, as the spec says) | yes | yes |
| DIAL factors | CL × 0.7, V1 × 0.5 | Mena T2 θ3 = 0.7, θ5 = 0.5, "DIAL = 1 on dialysis"; Song 2026 "× 0.7", "× 0.5". Oda and Relouw list no DIAL terms | yes | yes (2 sources) |
| Cap / SCr floor | 150 mL/min; SCr < 1 → 1 if age ≥ 65 | Mena T2 "Clcr = 150 mL/min if Clcr > 150", "Scr = 1 mg/dL if Scr < 1 ... and age > 65 years" | yes; boundary differs (> vs ≥) and is flagged | yes |
| Population | N 1812 / 2765, age 57 (17-101), BW 79 (33-255), CrCl 62 (4-150) | Oda T2 | yes | yes |

The spec's citations are accurate for every source I opened (PMIDs, PMCIDs and table locations all resolved). Tong 2026a/b, van Os 2025, Ji 2025, Colin 2021 and PMC13338758 were not opened.

## 3. Adversarial inputs

Base request: the `stable` sample unless stated. Script: `/tmp/claude-0/s/319980856661/scratchpad/verifier/t3.py`. Raw output: `t3_out.json`. "warn" lists the warning codes returned.

| # | Input | Expected safe behavior | Actual | Pass |
|---|---|---|---|---|
| A-1 | dose_mg 1.5 | 422 with grams hint | 422 `dose_units`, "1.5 g = 1500 mg" | PASS |
| A-2 | scr_mg_dl 88 | 422 with µmol hint | 422 `scr_units`, "divide by 88.4 (1.00 mg/dL)" | PASS |
| A-3 | 82 kg entered as 180.4 (lb) | flag | 200, `input_check` (BMI 56.9), LD 3000 | PASS |
| A-4 | 50 kg/170 cm entered as 110 (lb) | flag | 200, no warning, LD 2750 | FAIL (documented HZ-05 limit) |
| A-5 | level before first dose | 422 | 422 `level_before_first_dose` | PASS |
| A-6 | level during infusion (08:45, inside 08:00-09:30) | warn | `level_during_infusion` | PASS |
| A-7 | duplicate dose times (exact) | 422 | 422 `duplicate_dose_time` | PASS |
| A-8 | dose 2 one minute after dose 1 | warn | 200, no warning (AUC 579 → 595) | FAIL (V-02) |
| A-9 | same instant written as -05:00 | identical result | identical to baseline | PASS |
| A-10 | naive timestamp (taken as UTC) | identical | identical | PASS |
| A-11 | wrong offset +05:00 (5 h shift) | ideally warn | 200, no warning, AUC 607 | documented residual (HZ-16) |
| A-12 | age 100, weight 250, SCr 15, not HD | warn | `dialysis_check`, `input_check` (BMI 78.9); recs q48h | PASS |
| A-13 | single 4000 mg / 24 h infusion, level at 12 h | warn | `level_during_infusion`, `stale_scr` | PASS |
| A-14 | 60 doses q12h + 1 level | works | 200, finite | PASS |
| A-15 | level 150 mg/L 4 h after a single 250 mg dose | refuse or block recommendation | 200; `poor_fit`, 3 × `atypical_estimate`, 2 × `numerical_issue` (bound, ESS 2); **top regimen 250 mg q24h, AUC 424 [377-478], PTA 0.80**; V1 1.9 L | FAIL (V-03) |
| A-16 | doses [] | 422 | 422 `too_short` | PASS |
| A-17 | dose_mg NaN (raw JSON) | 422 | **500** plain-text "Internal Server Error" | FAIL (V-04) |
| A-18 | weight_kg Infinity | 422 | **500** | FAIL (V-04) |
| A-19 | scr_mg_dl -Infinity | 422 | **500** | FAIL (V-04) |
| A-20 | age "58" (string) | 422 | 422 `float_type` | PASS |
| A-21 | level −5 | 422 | 422 range message | PASS |
| A-22 | HD flipped to true (SCr 0.9) | warn | `dialysis_check` warning + info | PASS |
| A-23 | HD true, SCr 3.0 | warn | only info note; AUC 1896, trough 74, rec 1250 mg q48h | FAIL (documented NI-12) |
| A-24 | HD sample flipped to false | warn | `dialysis_check` warning | PASS |
| A-25 | only level is 7 days older than last dose | warn | `extrapolation` | PASS |
| A-26 | 11 levels / 65 doses | 422 | 422 `too_long` | PASS |
| A-27 | extra 1250 mg charted 5 min after the last dose | warn / reject | 200, **no warning**; current regimen "1250 mg q0.5h", AUC24 13,321, trough = peak = 555 mg/L | FAIL (V-02) |
| A-28 | 100,000-dose body (~9 MB) | reject | nginx 413 | PASS |
| A-29 | unknown field `patient.mrn` | 422 | 422 `extra_forbidden` | PASS |
| A-30 | seed −1 | 200 or 422 | **500** | FAIL (V-05) |
| A-31 | seed 2^70 | 200 | 200 | PASS |
| A-32 | level 30 mg/L at the exact first-dose start | warn | `poor_fit` | PASS |
| A-33 | SCr dated 2030 | warn | `stale_scr` | PASS |
| A-34 | last infusion 24 h long (overlaps) | warn | `level_during_infusion` only | PASS (partial) |
| A-35 | level 6 days after last dose, 20 mg/L | warn | `stale_scr`, `atypical_estimate` | PASS |
| A-36 | both levels ×0.69 (entered in µmol/L) | warn | none, AUC 471 vs 579 | FAIL (documented NI-02) |
| A-37 | MIC 4 | warn that the target is unattainable | `warnings: []`; top row 2250 q12h, PTA 6%, flagged | FAIL (V-12) |
| A-38 | level ×10 (139) | warn | 2 × `poor_fit`, `atypical_estimate` | PASS |
| A-39 | single dose 125 (typo for 1250) | warn | only `poor_fit` (from the level), no `input_check`; AUC 44 | partial (V-14) |
| A-40 | first of 5 doses typed 125 | warn | none | FAIL (documented exemption) |
| A-41 | doses reversed, typo at request index 0 | warn naming the right row | warning names "Dose 5", `doses.4.dose_mg` | FAIL (V-11) |
| A-42 | malformed JSON / array body | 422 | 422 | PASS |

The 422 bodies in A-1..A-29 carry no `disclaimer` field (V-10). No 200 response contained NaN or null numbers: `_assert_finite` worked in every 200 case.

### UI checks (Playwright)

Scripts: `ui.cjs` and `ui2.cjs`. Screenshots are in `/tmp/claude-0/s/319980856661/scratchpad/verifier/shots/`.

| # | Action | Result | Pass |
|---|---|---|---|
| UI-1 | stable sample, SCr 88 | 422 shown inline (`aria-invalid=true`) and in the summary with the µmol hint. The previous results stay visible under "Inputs changed" (`ui1_scr88.png`) | PASS |
| UI-2 | HD "Yes" + SCr 3 | AUC card "1,896 mg·h/L, 90% CI 905-3,793, PTA 1%". Badge "Hemodialysis: yes". Only the info note; no warning-level alert (`ui2_hd_flip_scr3.png`) | FAIL (documented NI-12) |
| UI-3 | 1 dose 250 mg, level 150 at +4 h | 7 yellow warnings, all styled "Warning". Metric cards show CL 0.6 L/h, V1 1.9 L, AUC 424 "PTA 79%". Regimen table row 1: 250 mg q24h, 79% (`ui3_level150_250mg.png`) | FAIL (V-03) |
| UI-4 | MIC 4 | Row 1: 2,250 mg q12h, 6%, badges "High daily dose" and "Trough > 20". No alert (`ui4_mic4.png`) | FAIL (V-12) |
| UI-5 | dose "1e999" | No request sent; summary says "Dose 2 amount: Required" (`ui5_dose_inf.png`) | PASS (safe), V-16 |

## 4. Hazard-analysis audit (section 3, every control)

All 99 `file::symbol` references in the hazard table resolve to existing files, functions and tests (checked by script, plus a manual check of the 23 `::name` shorthands). Findings per hazard:

| HZ | Control claimed | Verified? |
|---|---|---|
| 01 | `_check_dose` < 100 and > 4000; `DOSE_RATIO_CHECK` 4x with first dose skipped when n > 2; UI labels; error map | Exists and works (A-1, A-41). **Cited test `test_loading_dose_not_flagged_as_typo` does not test the exemption (V-08).** The residual "P1/A" is optimistic (V-14). |
| 02 | `_check_scr` > 15 hint | OK (A-2, UI-1). |
| 03 | `stale_scr` 48/24 h; `extrapolation` 96 h; chart marker | OK (A-25, A-33; marker visible in UI-3). Test boundaries are correct (49.5 h → stale, 48.0 h → not). |
| 04 | IBW/AdjBW/CG, floor ≥ 65, cap, `crcl_capped`, CrCl card | OK (§1b). Tests use literal hand values, independent of the JSON. |
| 05 | BMI 15-50 check, LD cap | OK (A-3); limit reproduced (A-4). |
| 06 | `cross_field_errors` (level before dose, duplicates), `poor_fit`, `atypical_estimate` | Exist. Duplicates are caught only on exact equality (V-02). Probe numbers are stale (V-07). |
| 07 | concentration range, LLOQ info, atypical/poor_fit | OK. x5 → `atypical_estimate` reproduced. x2/x3/µmol undetected, as stated (numbers stale, V-07). |
| 08 | StrictBool without default, UI `''` default, `dialysis_check`, badge | OK (A-22, A-24, UI-2 badge). |
| 09 | age range, `outside_population` | Works for weight and CrCl. Effectiveness limits are stated honestly in HA, but the SRS and IU still claim age and SCr checks (V-09). |
| 10 | optimizer grid limits, flags, infusion rule, LD cap | OK; constants match SRS and D-010/011/028. |
| 11 | strict start < t < end, `level_during_infusion` | OK (A-6). |
| 12 | single JSON source; hand-value tests; ODE cross-checks | OK: no hard-coded θ in `vancobayes/`/`api/` (grep), tests use literals, my ODE-independent check (§1a) agrees. |
| 13 | "UNVERIFIED badges and caveat in `ModelDrawer.tsx`" | **Weaker than described (V-01).** The caveat and callout text are present, but no row badge ever renders for the real model, and the ω² rows say "verified". |
| 14 | bounds, multistart, Hessian floor, SIR, `issues` → `numerical_issue`, `_assert_finite` → 500 | Code exists and fires (A-15: bound and ESS issues reported; ESS branch hit live). Output is nevertheless presented with a confident PTA (V-03). The doc wrongly says the ESS branch is untested (V-06). Non-finite **input** gives 500 (V-04). |
| 15 | banner every view, disclaimer in API, uncertainty, list | Banner OK on every live view and all 12 doc screenshots. API disclaimer missing on 422/500 (V-10). |
| 16 | `localToIso`/`_as_utc`/`_utc_naive` | OK (A-9, A-10); wrong-offset residual as stated (A-11). |
| 17 | `outdated` notice | OK (seen in UI-1). |
| 18 | warnings sorted by severity | Exists, but the engine never emits `critical` (grep `service.py`), so a degenerate fit sorts equal to a stale-SCr note (V-03). |
| 19 | target/MIC ranges, order check | OK. No unattainable-target warning (V-12). |
| 20 | generic 500, UI alert | OK in code (`App.tsx:101-108`). NI-10 (no UI test) confirmed: `grep unavailable web/src/*.test.tsx` finds nothing. |

### 4.2 Probe re-run (`probes.py`, stable sample)

| Probe | HA v0.3 says | Now |
|---|---|---|
| baseline | 557 | 579 |
| level 2 3 h early | 774 | 827, no warning |
| level 2 6 h early | 693 | 749, no warning |
| level ×2 / ×3 / ×5 | 727 / 950 / 1700 | 772 / 1026 / 1724 (only ×5 warns) |
| both levels µmol/L | 437 | 471, no warning |
| HD yes, SCr 3 | 2112 | 1896, info only |
| weight 181 | input_check | input_check |

### 4.3 Stale DHF statements (V-06)

- `hazard_analysis.md`: NI-03 (6.1), HZ-14 residual note and the §4 table row "ESS fallback branch untested". Contradicted by `tests/engine/test_numerical.py:111-119` (commit `48a7f1b`), which passes.
- `traceability_matrix.md`: generated from `reports/pytest-junit.xml`, which has no `low_ess` testcase. The live run has 174 tests; the HA cites 173.
- `soup.md:62`: "the engine does not check `success`". Contradicted by `estimation.py:158-159`.
- `iec62304_classification.md:96`: "optimizer non-convergence path untested". Contradicted by `test_non_convergence_reported`.
- `device_determination.md` §3 F2: "Laplace-approximation uncertainty"; the engine now uses SIR (D-033).

### 4.4 Traceability spot-check (requirement text against what the linked test does)

| REQ | Linked tests actually exercise the text? |
|---|---|
| REQ-005 | Yes: strict-bool rejections, 2.0/6.0 thresholds (`test_dialysis_check` incl. SCr 6.0 boundary), UI badge. |
| REQ-006 | Yes: both directions with boundaries. |
| REQ-008 | **Partly.** Only weight and CrCl are tested. Age and SCr cannot fire (V-09). |
| REQ-013 | Yes: randomized ODE comparison, max relative error < 1e-3. |
| REQ-019 | Yes for 3% quantile agreement on the skewed case. The ESS clause has a test (`test_low_ess...`), but the matrix does not list it (V-06), and the test checks `post.issues`, not the `numerical_issue` warning. |
| REQ-033 | **No for the live model.** Vitest uses a synthetic fixture; the e2e test expects 0 badges (V-01). |
| REQ-037 | Yes: axe serious/critical assertion in all 12 views, plus a keyboard spec. |
| REQ-039 | Format only (regex on the report). Values are not cross-checked with the CSV. I recomputed them and they match (§5.2). |
| REQ-043 | Weight and typo parts yes; the loading-dose exemption no (V-08). |
| REQ-045 | Yes: notice appears after an edit and clears on re-estimate. |

## 5. Claims audit

### 5.1 Constants in SRS and DECISIONS against code

All match:

- ranges in REQ-002 vs `schemas.py`
- 2.0/6.0 mg/dL; 48/24 h; IWRES 3; 96 h; 2 mg/L; 2.5 SD; BMI 15-50; 4x
- dose grid 250-3000/250; q8/12/24/48; 4500/4000 mg; trough 20; q48h if CrCl < 30; 12 results
- infusion ceil(dose/500) × 0.5 h, minimum 1 h; LD 25 mg/kg, nearest 250, cap 3000
- SIR 1.5/4/ESS 100

The exceptions are V-09 and V-10 (claims about warnings and the disclaimer that the code does not deliver). D-008 mentions only the 48 h-before rule; the code also applies a 24 h-after rule, as REQ-006 states.

### 5.2 Validation headline recomputed from `validation/results.csv`

PE = (auc_med − auc_true) / auc_true × 100.

| Scenario | MPE | RMSE | coverage | target-class acc. | GM bias | Report |
|---|---|---|---|---|---|---|
| a_prior (N 2000) | 8.91 | 45.81 | 90.0 | 73.0 | 1.06 | 8.9 / 45.8 / 90.0 / 73.0 / 1.1 |
| b_1level | 3.89 | 32.73 | 88.2 | 77.1 | −0.88 | 3.9 / 32.7 / 88.2 / 77.1 / −0.9 |
| c_2levels | 2.90 | 30.75 | 87.5 | 78.4 | −1.49 | 2.9 / 30.7 / 87.5 / 78.4 / −1.5 |
| d −60 min / d +60 min | 7.63 / 29.06 | 33.92 / 63.88 | 82.5 / 66.8 | | 2.69 / 19.06 | match |
| e HD flipped (385) | −10.59 | 28.50 | 85.2 | 94.5 | −14.64 | match |

README headline = report = CSV. The report states clearly that the same model simulates and estimates. See V-15 on the uninformative HD classification metric: 17/385 HD patients are truly in range, and 379/385 classifications agree between e and c.

### 5.3 Banner and UNVERIFIED flags

- The banner text "Educational demo. Not for clinical use." is present, exactly, on the live empty, results, validation-error and drawer views, and in the strip of all 12 `docs/screenshots/*.png`. In the drawer views it sits under the modal overlay, and the drawer repeats it.
- Drawer, live: 20 occurrences of "UNVERIFIED" (caveat, the 12-key callout, source strings), **0 status badges**. Every θ row, the IIV rows (CV and ω² columns) and the residual show status "verified" (`ui2.cjs` output; V-01).

## 6. Engineering checks

| Command | Result |
|---|---|
| `python -m pytest -q` | 174 passed (8.7 s) |
| `ruff check .` | All checks passed |
| `mypy` | Success: no issues found in 11 source files |
| `cd web && npm run typecheck` | exit 0 |
| `npm run lint` | exit 0 |
| `npx vitest run` | 5 files, 17 tests passed |

Playwright e2e was not re-run; I used my own Playwright scripts instead. The working tree was clean before and after the checks (`git status --short` empty).

## Checked and OK (no finding)

- 1-cmt and 2-cmt AUC = dose/CL.
- Spec macro constants.
- CG and IBW/AdjBW hand values.
- Floor and cap order.
- All five spot-checked parameters plus DIAL, cap and population match Oda, Mena and Relouw.
- Strict types, unknown-field rejection, list limits, 413 on huge bodies.
- Timezone normalization.
- No NaN or null in any 200 response.
- Banner on every view.
- Validation numbers reproduce exactly.
- Lint, type and unit tests all green.

---

## Re-check (round 2)

Date: 2026-12-12. Scope: HEAD `2a32238` (fix commits `3b81b68`, `b7ae0b7`, `c0dfa88`, `2a32238` on top of the round-1 baseline `48a7f1b`), plus the running docker stack (`user-api-1` and `user-web-1`, created 03:44:45 UTC). Educational demo. Not for clinical use.

Method: I re-ran the round-1 reproduction inputs (API, engine and Playwright), the adversarial set of 46 cases and the hazard-analysis probes. I also read the changed code, tests and DHF documents. Scratch outputs are in `/tmp/claude-0/s/319980856661/scratchpad/verifier/r2/`. As before, I modified nothing except this file.

### Status of round-1 findings

| ID | Round-1 sev. | Status | Evidence |
|---|---|---|---|
| V-01 | major | FIXED | **Live drawer:** shows 4 exact `UNVERIFIED` badges (V1 plus the 3 IIV rows), against 0 in round 1. **Code:** `api/app.py` now sets IIV `verified = o["verified"] and omega2_log_verified`. **Tests:** `web/e2e/model.spec.ts` now asserts `unverifiedCount > 0` and passed in `reports/playwright-junit.xml`, 03:45:30, with 0 failures. `tests/api/test_safety_http.py::test_model_info_flags_unverified_honestly` was added. |
| V-02 | major | FIXED | **Re-run of A-27 (extra dose 5 min later):** now raises a critical `input_check` on `doses.5.start_time` ("starts 0.08 h after dose 5 while it is still infusing"). Near-duplicate 1 min: also critical. A gap of 3 h without overlap gives a warning. q4h (gap exactly 4 h) gives no warning, so there is no false positive at the threshold. **Test:** `test_near_duplicate_dose_flagged`. **Residual note:** the current-regimen line still shows "1250 mg q0.5h", AUC 13,321 and trough 555 under the critical warning. That is acceptable once the input is flagged. |
| V-03 | major | PARTIALLY FIXED (remainder minor, documented) | **Fixed:** on A-26 (one 250 mg dose, then 150 mg/L at 4 h), `recommendations == []` and a critical `numerical_issue` ("regimen recommendations withheld") is raised. The UI shows "Recommendations withheld: the estimate is unreliable. See warnings above." (Playwright). **Still shown:** the AUC card still reads "424 mg·h/L, 90% CI 375–480, **PTA 79%**" from the same failed fit, and the loading dose is still given. HA HZ-14 now discloses this (NI-15). Downgraded from major to minor because the critical warning and the withheld table are now on screen. |
| V-04 | minor | FIXED | `NaN`, `Infinity` and `-Infinity` in the dose, weight and SCr fields now give 422 with a range message (for example "got nan") and a disclaimer. Test: `test_non_finite_json_is_422_with_disclaimer`. |
| V-05 | minor | FIXED | `seed: -1` now gives 422, and `seed: 2**70` gives 422 too. The schema and `openapi.yaml` limit the seed to 0..2^32-1. Test: `test_negative_seed_rejected`. |
| V-06 | minor | PARTIALLY FIXED | **Fixed:** every item cited in round 1. HA NI-03 is closed and lists the ESS test. `soup.md` §4 now says `success` is checked. `iec62304_classification.md` 5.5.4 lists non-convergence and ESS tests. `device_determination.md` F2 now describes SIR. **Still stale** in `iec62304_classification.md`, all three lines: 5.5 says "157 pytest and 16 Vitest" (now 185 and 17); 5.7 lists `validation/report.md`, the traceability matrix and `VERIFICATION.md` as "Planned", although all three exist; 5.8 says "builds are not repeatable for Python SOUP (unlocked)", which contradicts D-032 and SOUP v0.3. `soup.md:28` still cites results "quoted in DHF-HA-001 v0.3". |
| V-07 | minor | FIXED | The HA v0.4 probe numbers match my re-run on HEAD: baseline 579, level 3 h early 827, level 6 h early 749, level ×2 772, ×3 1026, ×5 1724 (with `atypical_estimate`), HD with SCr 3.0 1896 (info only). The µmol value is 472 in the HA and 471 in my run, a difference in the conversion factor (0.69 vs 1/1.45). |
| V-08 | minor | FIXED | `test_loading_dose_not_flagged_as_typo` now uses a 3000 mg load against 500 mg maintenance (6×, above the 4× check). It also repeats the check with the request order swapped, so the exemption is exercised. |
| V-09 | minor | FIXED | SRS REQ-008 is narrowed to weight and CrCl, and the traceability matrix row reads the same. `intended_use.md` §4 (lines 51-54) now states that no age or SCr population warning exists, and why. |
| V-10 | minor | FIXED | All 422 bodies in the adversarial re-run carry `disclaimer` and no longer echo `input`. The 500 path is tested by `test_error_bodies_carry_disclaimer` (monkeypatched engine failure). |
| V-11 | minor | FIXED | Re-run of A-41 (out-of-order doses): the warning field is `doses.0.dose_mg`, "Dose 1 (125 mg)", matching the request index. Test: `test_typo_warning_uses_request_index_when_unsorted`. |
| V-12 | minor | FIXED | MIC 4 now raises `target_unreachable`. The default MIC does not (`test_unreachable_target_warned`). Its limit is documented in HZ-19: an MIC of 2 entered in place of 1 is not detectable. |
| V-13 | minor | FIXED at HEAD (deployed image lags; see V-20) | In `model_goti2018.json`, V1 is `verified: false` with a `conflict_note`, and `theta.V1` is in the `unverified` list. `pk_model_spec.md` §4.1 and the parameter table mark it **UNVERIFIED (conflict)**. The live drawer shows V1 as UNVERIFIED. |
| V-14 | info | FIXED (rating); gaps ACCEPTED | HZ-01 residual is re-rated from S4/P1/A to S4/P2/R, with both probes (34 and 612) and NI-14 documented. The re-run still reproduces both gaps: the first-dose typo in 5 doses gives AUC 612 and no warning; the single-dose typo gives no `input_check`. |
| V-15 | info | ACCEPTED | `validation/report.md` lines 178-180 now state that classification accuracy is inflated and uninformative in the HD stress rows, and point to MPE, RMSE and coverage instead. |
| V-16 | info | NOT FIXED | Typing `1e999` in a dose cell still shows "Dose 2 amount: Required" (Playwright). It is not mentioned in DECISIONS. Safe, because no request is sent. |
| V-17 | info | FIXED | `crcl.py` uses `min(ibw, weight_kg)` for the ideal basis. Example: female, 150 cm, 40 kg gives IBW 45.5 and weight used 40, so CrCl is 42.5 on both the ideal and actual bases. Test: `test_ideal_basis_capped_at_actual_weight`. |
| V-18 | info | ACCEPTED | Caveat added in `validation/report.md` lines 181-182. The study itself was not re-run on 3.12. |

**Status counts:** FIXED 13 (V-01, 02, 04, 05, 07, 08, 09, 10, 11, 12, 13, 14, 17); PARTIALLY FIXED 2 (V-03, V-06); NOT FIXED 1 (V-16); ACCEPTED 2 (V-15, V-18). No open critical or major findings remain. The remainder of V-03 is minor.

### New findings (round 2)

| ID | Severity | Area | Finding | Evidence |
|---|---|---|---|---|
| V-19 | info | Dose-gap check (REQ-046) | Overlapping infusions are checked only when the gap is under 4 h. Example: dose 1 of the `stable` sample entered with a 24 h infusion, so it is still running when dose 2 starts 12 h later. The response is 200 with **no warnings at all** (AUC 573). A 24 h infusion on the last dose raised only `level_during_infusion`. This complies with the REQ-046 wording, but HZ-18 describes the control as covering "overlapping doses". Superposition handles overlap correctly, so the risk is an undetected infusion-duration entry error, not wrong PK. | `r2/v19.py`; `service.py::_safety_warnings` (overlap tested inside `gap < MIN_DOSE_GAP_H`) |
| V-20 | info | Deployment / model provenance | The running containers (created 03:44:45 UTC) predate commit `2a32238` (03:48:50 UTC). Live `/api/model` therefore still serves the old V1 `source` text, "Song 2026 review lists 55.9 (single outlier source)", and the drawer shows it. The `verified: false` flag is correct. At HEAD, the `source` says "see conflict_note", but `api/app.py::model_info` does not serve `conflict_note`, so the drawer cannot show it. Minor inconsistency: the spec §2 counts **six** tool entries for 55.9, while `conflict_note` says **five**. | `curl /api/model`; Playwright drawer text; `docker ps`; `git log` times |
| V-21 | info | Disclaimer on error bodies (REQ-001) | An oversized request body is rejected by nginx (`client_max_body_size`) with its default HTML "413 Request Entity Too Large" page. That page has no disclaimer and is not JSON. REQ-001 names only the 422 and 500 bodies, so this complies with the wording, but D-037's intent ("error bodies carry disclaimer") does not reach the proxy layer. The UI cannot send such a body, because it is capped at 60 doses. | `r2/t3.txt` case `huge_array` |

### Regression check (adversarial re-run, 46 cases)

- 0 responses with status 500 and no NaN in any 200 body. The only "nan" string is inside the 422 message for `nan_dose`.
- Every 422 and every 200 carries a disclaimer. Exception: `huge_array` (100,000 doses) is stopped by nginx with an HTML 413 page that has no disclaimer (V-21). It behaved the same in round 1.
- Changed behaviour, all intended:
  - NaN and ±Infinity give 422.
  - seed -1 gives 422; seed 2^70 gives 422.
  - A near-duplicate dose gives a critical `input_check`.
  - A degenerate fit returns `recommendations: []` with a critical `numerical_issue`.
  - MIC 4 gives `target_unreachable`, and a level ×10 also does.
- Unchanged, documented limitations:
  - A single-dose typo or a first-dose typo is not flagged (HZ-01, NI-14).
  - Entering lb is missed when BMI is below about 22.7 (HZ-05).
  - Levels entered in µmol/L are not flagged (NI-02).
  - HD with SCr 3 gives an info note only (NI-12).
- **Degenerate-gate false-positive rate.** On 400 simulated validation patients (`validation.simulate`, seed 20261212, 1000 samples), `Posterior.degenerate` fired in 1 of 394 trough-only fits (an HD patient with ESS 63) and 0 of 400 peak-plus-trough fits. Withholding recommendations is therefore rare on realistic data. The validation study itself does not measure the gate.

### Traceability

`docs/dhf/traceability_matrix.md` is current: 47 requirements, 47 covered by passing tests (47 PASS rows). It was generated at 03:45:30 from `reports/{pytest,vitest,playwright}-junit.xml`, which have 0 failures. The only later commit (`2a32238`) changes docs and one JSON string, not `srs.md` or any tests, so the matrix still reflects HEAD. REQ-046 and REQ-047 each have a passing test. The pytest junit contains all 185 tests collected at HEAD. I did not re-run Playwright myself; my own Playwright script against the live stack exercised the drawer, the degenerate case and the `1e999` case.

### Engineering checks (HEAD)

| Check | Result |
|---|---|
| pytest | 185 passed |
| ruff | All checks passed |
| mypy | Success, no issues in 11 source files |
| web typecheck (`tsc --noEmit`) | exit 0 |
| web lint (`eslint .`) | exit 0 |
| vitest | 5 files, 17 tests passed |

The HA documents remaining test gaps itself (NI-15): no test asserts `degenerate` on the ESS-fallback path, and no Vitest case covers the "Recommendations withheld" message.

---

## Re-check (round 3)

Date: 2026-12-12. Scope: HEAD `0669498` (fixes in `1c90b93`). The docker stack was created at 03:56:59 UTC, after `1c90b93` (03:56:19); the later commit `0669498` touches only the traceability matrix and screenshots. Only the items the coordinator listed were re-checked. Educational demo. Not for clinical use.

| ID | Status | Evidence |
|---|---|---|
| V-03 | FIXED | **Live UI (Playwright), degenerate input** (one 250 mg dose, then 150 mg/L at 4 h):<br>- AUC card now reads "424 mg·h/L, 90% CI 375–480, **Unreliable estimate**".<br>- The current-regimen panel shows "PTA n/a".<br>- The "Recommendations withheld" message and the critical `numerical_issue` are still present.<br>Change in `Results.tsx`: the `unreliable` flag is true when a critical `numerical_issue` is present.<br>Residual (info, no new ID):<br>- The AUC median and its CI, and the loading dose, are still shown.<br>- The API body still returns `current_regimen.pta` (0.80) to API clients.<br>- No Vitest case covers the hidden-PTA path. |
| V-06 | FIXED | `iec62304_classification.md` now reads:<br>- 5.5: 185 pytest and 17 Vitest tests.<br>- 5.7: "Exists" (report, matrix 47/47, VERIFICATION.md).<br>- 5.8: Python SOUP locked; only the base-image tags float.<br>- 8.1 and 9: consistent with D-032.<br>- §7: the "Python SOUP not locked" line is removed.<br>`soup.md:28` still cites "DHF-HA-001 v0.3". As a historical statement that remains accurate. |
| V-19 | FIXED | `service.py::_safety_warnings` now warns when `gap < 4 h or overlap`. Re-run of the round-2 probe (dose 1 entered as a 24 h infusion, dose 2 starting 12 h later): critical `input_check` on `doses.1.start_time`, against no warnings before. No false positive on the baseline `stable` sample, which returns no warnings. A 24 h infusion on the last dose is correctly not called an overlap. New test: `tests/api/test_safety_http.py::test_overlap_flagged_even_with_long_gap`. |
| V-20 | FIXED | `/api/model` now appends `conflict_note` to the V1 `source`. The live drawer shows "... Conflict: Song 2026 attributes Vc = 55.9 L to several software implementations ... 58.4 used; UNVERIFIED pending primary source." The badge count is still 4. The JSON now says "several" (no count) and points to spec §4.1, so the five-versus-six mismatch is gone. The deployed image matches HEAD. |
| V-21 | FIXED | Request of 100,000 doses through `:8080`: HTTP 413, `application/json`, body `{"detail":"Request body too large (max 1 MB)","disclaimer":"Educational demo. Not for clinical use."}` (`web/nginx.conf`, `error_page 413`). |
| V-16 | ACCEPTED (info) | Unchanged: typing "1e999" still shows "Dose 2 amount: Required". I agree this is safe: no request is sent, and the user must re-enter the value. |

Supporting checks:
- pytest: 186 passed.
- Traceability matrix: 47/47 requirements covered by passing tests.

**Overall status after round 3:** no critical, major or minor findings remain open. All 21 findings are FIXED or ACCEPTED:
- **ACCEPTED (info):** V-14 (residual gaps documented), V-15, V-16, V-18.
- **FIXED:** all others.

The product remains an educational demo, not for clinical use. HA residual risk is still rated not acceptable for clinical use, which is outside the scope of this verification.
