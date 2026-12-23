# VancoBayes population PK model specification: Goti 2018

Status: secondary-verified, except V1 (UNVERIFIED, conflicting sources; section 4.1) and the items marked UNVERIFIED below. Machine-readable copy: `vancobayes/model_goti2018.json`. That JSON is the single source of truth; this document explains it.

**Read this first.** The primary paper's full text and its 2019 erratum are paywalled (HTTP 402) and were **not read**. PubMed confirmed the citation metadata and the abstract. Every number below comes from independent secondary sources that reproduce the final model. Each value names its source and table. Page and table numbers in the primary paper are **UNVERIFIED** for all values. I do not know what the 2019 erratum corrected, and it could affect any value. Before any non-educational use, someone with journal access must check the primary Table (final model), the Methods (CrCl computation), and the erratum.

---

## 1. Citations (verified on PubMed)

| Item | Value | How verified |
|---|---|---|
| Primary | Goti V, Chaturvedula A, Fossler MJ, Mok S, Jacob JT. Hospitalized Patients With and Without Hemodialysis Have Markedly Different Vancomycin Pharmacokinetics: A Population Pharmacokinetic Model-Based Analysis. *Ther Drug Monit.* 2018 Apr;40(2):212-221. | PubMed metadata, PMID 29470227 |
| DOI / PMID | 10.1097/FTD.0000000000000490 / 29470227 | PubMed |
| Erratum | *Ther Drug Monit.* 2019 Aug;41(4):549. doi:10.1097/FTD.0000000000000666, PMID 31306395 | PubMed correction notice. **Content not accessible.** |
| PMC full text | none (subscription only) | Europe PMC: `isOpenAccess=N`, no PMCID |
| Guideline | Rybak MJ, Le J, Lodise TP, Levine DP, Bradley JS, Liu C, Mueller BA, Pai MP, Wong-Beringer A, Rotschafer JC, Rodvold KA, Maples HD, Lomaestro BM. Therapeutic monitoring of vancomycin for serious methicillin-resistant *Staphylococcus aureus* infections: A revised consensus guideline and review by the ASHP, IDSA, PIDS, and SIDP. *Am J Health-Syst Pharm.* 2020;77(11):835-864. | PubMed metadata |
| DOI / PMID | 10.1093/ajhp/zxaa036 / 32191793 | PubMed |
| Guideline executive summary (used to verify content) | Rybak MJ et al. *J Pediatric Infect Dis Soc.* 2020;9(3):281-284. doi:10.1093/jpids/piaa057, PMID 32659787, PMC7358040 | PubMed and PMC page |

The primary abstract (PubMed) states the following, which is verified primary content:
- The model is 2-compartment.
- Between-subject variability is on CL, Vc, and Vp.
- In the final model, creatinine clearance is retained as a covariate on CL, and hemodialysis status is retained on both CL and Vc. Hemodialysis was significant on Vp during covariate screening but was **not retained** in the final model.
- The data are routine TDM data from two 500-bed academic medical centers, analysed with NONMEM 7.2/7.3.

### Secondary sources used (numbers cross-checked)
| Tag | Citation | Where the Goti values appear |
|---|---|---|
| **Mena 2023** | Mena M, Garcia JC, Bustos RH. *Antibiotics (Basel)* 2023;12(2):301. doi:10.3390/antibiotics12020301, PMID 36830212, PMC9952184 | Table 2 (full model incl. DIAL, cap, SCr rule, IIV); Table 1 footnote; Section 4.1 |
| **Oda 2023** | Oda K, Yamada T, et al. *Clin Transl Sci* 2023;16(11):2265-2275. doi:10.1111/cts.13626, PMID 37718491, PMC10651648 | Table 2 (thetas, IIV, residual, N, demographics); no DIAL terms |
| **Relouw 2026** | Relouw FJA, et al. *CPT Pharmacometrics Syst Pharmacol* 2026;15(8):e70313. doi:10.1002/psp4.70313, PMID 42549629, PMC13733365 | Table 2 (thetas, IIV, residual); no DIAL terms |
| **Ji 2025** | Ji C, Garcia J, et al. *Br J Clin Pharmacol* 2025;91(3):856-865. doi:10.1111/bcp.16334, PMID 39520248, PMC11862783 | Table 1 (N, HD n, age, weight, sex); Discussion (HD lowers CL 30%); Methods 2.2.2 (CrCl imputation for HD) |
| **Song 2026** | Song X, et al. *Pharmacol Res Perspect* 2026;14(1):e70218. doi:10.1002/prp2.70218, PMID 41618547, PMC12859171 | Software review, table of dosing tools: the Goti model is written as "CL = 4.5 x (CLcr/120)^0.8 x 0.7; Vc = **55.9** x (BW/70) x 0.5" in six tool entries (DoseMe, TDMx, Tucuxi, vancovanco calculator, RxStudio, ID-ODS; tool names taken from the adjacent table rows), each citing Goti 2018. This V1 value conflicts with the journal sources (section 4). |
| **van Os 2025** | van Os W, ..., Hughes JH, Tong DMH, Keizer RJ. *CPT Pharmacometrics Syst Pharmacol* 2025;14(10):1650-1660. doi:10.1002/psp4.70084, PMID 40734640, PMC12521055 | Table 1 ("1812/2765"; footnote a: SCr rounding rule) |
| **Tong 2026a** | Tong DMH, Keizer RJ, Hughes JH. *Ther Drug Monit* 2026;48(6):780-788. doi:10.1097/FTD.0000000000001432, PMID 41510782, PMC13747282 | Results (CrCl cap 150 "as described by Goti"); Introduction (HD effect averaged over the course) |
| **Tong 2026b** | Tong DMH, Brooks JT, Keizer RJ, Hughes JH. *JAC Antimicrob Resist* 2026;8(1):dlag016. PMID 41710913, PMC12910383 | Introduction (SCr rounding for elderly; "modified Goti") |
| **Colin 2021** | Colin PJ, Eleveld DJ, Hart A, Thomson AH. *Ther Drug Monit* 2021;43(1):126-130. PMID 33278242, PMC7803436 | Methods (CG CrCl^0.8; TBW linear on V; mostly trough samples) |
| PMC13338758 (2026) | Simulation study, Methods | CL 4.5, Vc 58.4, Vp 38.4, Q 6.5, (CrCl/120)^0.8, (WT/70) |

---

## 2. Structural model

The model is two-compartment with zero-order IV infusion into the central compartment and first-order elimination from the central compartment.

```
dA1/dt = R(t) - (k10 + k12)*A1 + k21*A2
dA2/dt = k12*A1 - k21*A2
C(t)   = A1 / V1                     [mg/L]; A in mg, V in L, t in h, R in mg/h

k10 = CL/V1     k12 = Q/V1     k21 = Q/V2
alpha, beta = 0.5 * [ (k10+k12+k21) +/- sqrt( (k10+k12+k21)^2 - 4*k10*k21 ) ]   (alpha > beta)
```

**Worked check values.** These are computed by me and are not from a source.
- Typical non-HD patient with CrCl 120 mL/min and 70 kg:
  - k10 = 0.07705 h^-1, k12 = 0.11130, k21 = 0.16927
  - alpha = 0.31640 h^-1, beta = 0.04122 h^-1
- HD patient with CrCl 10 mL/min and 80 kg:
  - CL = 0.4315 L/h, V1 = 33.371 L
  - alpha = 0.37108 h^-1, beta = 0.00590 h^-1

## 3. Covariate model (final model)

```
CL = 4.5  * (CrCl/120)^0.8 * 0.7^DIAL      [L/h]
V1 = 58.4 * (WT/70)        * 0.5^DIAL      [L]
Q  = 6.5                                   [L/h]
V2 = 38.4                                  [L]
```

- **CrCl** is Cockcroft-Gault in mL/min, computed after the SCr floor rule and then capped at 150 mL/min (section 7).
- **WT** is total body weight in kg (Mena 2023 Table 2 "TBW"; Colin 2021 "total body weight").
- **DIAL** is 1 if the patient is on (intermittent) hemodialysis and 0 otherwise (Mena 2023 Table 2).

## 4. Parameter table

| Symbol (JSON key) | Value | Unit | Source (secondary table) | Status |
|---|---|---|---|---|
| CL | 4.5 | L/h | Mena 2023 T2; Oda 2023 T2; Relouw 2026 T2; Song 2026; PMC13338758 | VERIFIED (secondary, 4+ sources) |
| V1 | 58.4 | L | Mena 2023 T2; Oda 2023 T2; Relouw 2026 T2; PMC13338758. **Song 2026 gives 55.9 for six software tools.** | **UNVERIFIED** (conflict; see 4.1) |
| Q | 6.5 | L/h | Mena 2023 T2; Oda 2023 T2; Relouw 2026 T2; PMC13338758 | VERIFIED (secondary) |
| V2 | 38.4 | L | same as Q | VERIFIED (secondary) |
| CL_CRCL_EXP | 0.8 | - | Mena, Oda, Relouw T2; Colin 2021 text | VERIFIED (secondary) |
| CrCl reference | 120 | mL/min | Mena, Oda, Relouw T2 | VERIFIED (secondary) |
| CL_DIAL | 0.7 | - | Mena 2023 T2; Song 2026; Ji 2025 Discussion ("lowered CL by 30%") | VERIFIED (secondary) |
| V1_DIAL | 0.5 | - | Mena 2023 T2; Song 2026 | VERIFIED (secondary, 2 sources) |
| V1_WT_EXP | 1 (linear) | - | Mena, Oda, Relouw T2; Colin 2021 | VERIFIED (secondary) |
| Weight reference | 70 | kg | Mena, Oda, Relouw T2 | VERIFIED (secondary) |
| CrCl cap | 150 | mL/min | Mena 2023 T2 and Section 4.1; Tong 2026a Results | VERIFIED (secondary). Tong 2026a writes "mL/min/1.73 m2". |
| SCr floor | SCr < 1.0 set to 1.0 mg/dL in elderly patients | mg/dL | Mena 2023 T2 (age **>65**); van Os 2025 T1 fn a (age **>=65**); Tong 2026b | Rule VERIFIED; age boundary UNVERIFIED |
| CG weight basis | ? | - | not found | **UNVERIFIED** |
| Primary page/table numbers | ? | - | primary not accessed | **UNVERIFIED** |

### 4.1 V1 conflict: 58.4 vs 55.9 L

| Value | Where it appears | Kind of source |
|---|---|---|
| 58.4 L x (WT/70) | Oda 2023 Table 2, Mena 2023 Table 2, Relouw 2026 Table 2 (independent model-evaluation papers that list the Goti final estimates); PMC13338758 Methods | Peer-reviewed reproductions of the published parameter table |
| 55.9 L x (BW/70) | Song 2026 software table, in the Goti entry of six dosing tools: DoseMe, TDMx, Tucuxi, vancovanco calculator, RxStudio, ID-ODS. Checked in the PMC full text (PMC12859171) on 2026-12-12 | A review describing what commercial and academic tools implement, as transcribed by the review authors |

What is not known:

- Whether each tool independently uses 55.9, or the review authors transcribed one formula into all six entries. The six entries are textually identical, including the unconditional "x 0.7" and "x 0.5" dialysis multipliers.
- What the 2019 erratum (Ther Drug Monit 2019;41(4):549) changed. A corrected Vc in the erratum would explain why the software entries differ from papers that cite the original table. This is a hypothesis, not a finding.

An earlier version of this spec called 55.9 a "single outlier source" and marked V1 VERIFIED. That understated the conflict: a review that attributes the value to six dosing tools is not a single implementation. V1 is therefore **UNVERIFIED** (`theta.V1.verified = false`, with a `conflict_note`, in the model JSON; D-034). The engine keeps 58.4 because three journal tables agree on it. The difference is 4.3%. It shifts the V1 prior and the predicted peaks. Steady-state AUC24 equals daily dose / CL, so V1 changes the AUC estimate only indirectly, through the CL that the fit infers from measured levels. The calculator can compare this effect for a single estimate. Set `options.include_v1_sensitivity` to compare the median steady-state AUC24 with the same observations, regimen, sample count and seed under each coefficient. The comparison does not establish which coefficient is correct. Before any non-educational use, the primary Table and the erratum must decide the value.

## 5. Inter-individual variability

The IIV is log-normal: P_i = TV(P) * exp(eta_i), with eta ~ N(0, omega^2). All sources report it as %CV.

| Param | %CV (as published) | omega^2 = ln(CV^2+1) | omega^2 if CV = sqrt(omega^2) | Source | Status |
|---|---|---|---|---|---|
| CL | 39.8 | 0.14704 | 0.15840 | Mena T2; Oda T2; Relouw T2 | CV VERIFIED (secondary); conversion UNVERIFIED |
| V1 | 81.6 | 0.51034 | 0.66586 | same | as above |
| V2 | 57.1 | 0.28220 | 0.32604 | same | as above |
| Q | none | - | - | Primary abstract (IIV only on CL, Vc, Vp); Oda T2 "[Fixed]" | VERIFIED |
| Correlations | none reported | - | - | no source reports any | **UNVERIFIED** (implement diagonal) |

The JSON uses omega2_log = ln(CV^2+1), which is the exact conversion for a log-normal distribution. Many NONMEM papers instead report %CV as 100*sqrt(omega^2). If Goti did that, the true omega^2 values are those in the right-hand column. The difference matters most for V1 (0.510 vs 0.666).

## 6. Residual error

| Component | Value | Source | Status |
|---|---|---|---|
| Proportional | 22.7 % (SD scale, 0.227) | Oda 2023 T2; Relouw 2026 T2 | VERIFIED (secondary) |
| Additive | 3.4 mg/L (SD) | Oda 2023 T2; Relouw 2026 T2 | VERIFIED (secondary) |
| Form | Y = IPRED*(1+eps_p) + eps_a, Var = (0.227*IPRED)^2 + 3.4^2 | inferred from "22.7% proportional + 3.4 mg/L" | exact NONMEM coding UNVERIFIED |

Mena 2023 Table 2 prints the Goti residual as sigma 5.13 and 3.4 "SD mg/L". That entry is ambiguous and I did not use it.

## 7. Studied population (for "outside studied population" warnings)

| Item | Value | Source | Status |
|---|---|---|---|
| Patients | 1812 | Oda 2023 T2; Ji 2025 T1; van Os 2025 T1 | VERIFIED (secondary) |
| Samples | 2765 | same | VERIFIED (secondary) |
| On hemodialysis | 335 (18.5%, computed) | Ji 2025 T1; "approximately 20%" per PMC12494056 Discussion | VERIFIED (secondary) |
| Male | 969 (53.5%) | Ji 2025 T1 | single source |
| Age, years | median 57 (range 17-101) | Oda 2023 T2; Ji 2025 T1 | VERIFIED (secondary) |
| Weight, kg | median 79 (range 33-255) | Oda 2023 T2; Ji 2025 T1 | VERIFIED (secondary) |
| CrCl, mL/min | median 62 (range 4-150) | Oda 2023 T2 only | **UNVERIFIED** (single source) |
| SCr | not found | - | **UNVERIFIED** (null) |
| Setting | 2 academic 500-bed centers; routine TDM; Jan 2011-Dec 2012; mostly troughs, about two-thirds of patients had 1 sample | Primary abstract; Ji 2025 Discussion; Colin 2021 Methods | VERIFIED |

## 8. Guideline targets (Rybak 2020)

I verified these through the authors' executive summary (JPIDS 2020;9:281-284, Table 2). I did not read the full AJHP text, so its page numbers are **UNVERIFIED**.

| Point | Statement | Location |
|---|---|---|
| Target | Individualized AUC/MIC(BMD) 400-600, assuming MIC 1 mg/L, for serious MRSA (A-II). Rationale: efficacy while improving safety. | Rec 1 |
| Method | AUC-guided dosing is preferred. Options are two levels with first-order equations, or Bayesian software with 1-2 levels (preferably peak and trough). Trough-only Bayesian estimation may be feasible but needs more data. | Rec 8 |
| Bayesian | May help because it does not require steady-state levels. The guideline does not rank Bayesian strictly above two-level equations. | Recs 2, 8 |
| Trough-only | Trough-only monitoring targeting 15-20 mg/L is no longer recommended for serious MRSA (A-II). | Rec 3 |
| Maintenance | 15-20 mg/kg actual body weight every 8-12 h for most patients with normal renal function, MIC 1 mg/L (A-II). | Rec 9 |
| Loading | 20-35 mg/kg actual body weight, max 3000 mg, may be considered in critically ill patients with suspected or documented serious MRSA, intermittent dosing (B-II). | Rec 12 |
| Obesity | Loading 20-25 mg/kg actual body weight, max 3000 mg. Maintenance usually no more than 4500 mg/day. | Rec 13 |
| Intermittent HD | Use pre-dialysis levels extrapolated to AUC. Pre-HD 15-20 mg/L likely corresponds to AUC 400-600 over the prior 24 h. Levels, not strict weight-based doses, should drive dosing. **Specific HD mg/kg doses UNVERIFIED** (not in the executive summary). | Rec 14 |
| AKI | The executive summary gives **no adult AUC threshold** for AKI. "AUC > 600 causes AKI" is **UNVERIFIED** and should not be stated as a guideline fact. The only explicit AKI thresholds (AUC 800, trough 15) are pediatric. | Rec 21 (pediatric) |

## 9. Implementation notes

1. **CrCl computation, in this order:**
   1. Apply the SCr floor: if age >= 65 and SCr < 1.0 mg/dL, use SCr = 1.0. The boundary is >65 per Mena and >=65 per van Os, so the two rules differ only at exactly age 65.
   2. Compute Cockcroft-Gault: CrCl = (140-age)*Wt/(72*SCr), multiplied by 0.85 if female.
   3. Cap at 150 mL/min.
   - The CG weight is **UNVERIFIED**. Default to total body weight, and expose it as a config value (`crcl_weight_basis`) that is displayed in the UI as an assumption.
   - Note that the "modified Goti" model used by InsightRX drops the SCr floor because the floor reduced accuracy in elderly patients (Tong 2021, TDM 43:139, cited by van Os 2025 and Tong 2026b). The default should stay faithful to the original model.
2. **Dialysis:**
   - DIAL is a time-invariant 0/1 patient flag that multiplies CL by 0.7 and V1 by 0.5.
   - It does not model intradialytic clearance or session timing (Ji 2025; Tong 2026a).
   - The CrCl term still applies to HD patients. How the study obtained CrCl for them is **UNVERIFIED**. Compute CrCl from the entered SCr like any other patient, and show a warning.
   - CRRT, SLED and peritoneal dialysis are not represented in the model, so they are out of scope.
3. **Outside the studied range:**
   - Warn, but do not extrapolate silently, when age < 17 or > 101, weight < 33 or > 255 kg, or CrCl < 4 mL/min.
   - CrCl above 150 is capped, never extrapolated.
   - Recommended: refuse age < 18, because this is an adult model with a single 17-year-old minimum.
   - Show the uncapped CrCl next to the value the model actually used.
4. **Bayesian MAP:**
   - Prior: log-normal etas using the diagonal omega^2 values above.
   - Likelihood: combined error with Var = (0.227*IPRED)^2 + 3.4^2.

## 10. Verification log

| Value | How confirmed | Confirmed? |
|---|---|---|
| Citations (both), DOIs, PMIDs, erratum existence | PubMed get_article_metadata | Yes (primary metadata) |
| 2-cmt structure; IIV on CL/Vc/Vp; final covariates CrCl to CL and HD to CL and Vc | Primary abstract on PubMed | Yes (primary) |
| CL 4.5, exp 0.8, ref 120, Q 6.5, V2 38.4, IIV 39.8/81.6/57.1 | Mena T2, Oda T2, Relouw T2 (agree); PMC13338758 for the thetas | Yes (secondary) |
| V1 58.4 | Oda, Mena, Relouw T2 and PMC13338758 give 58.4; Song 2026 gives 55.9 for six software tools; erratum unknown | **No** (conflict, section 4.1) |
| HD factors 0.7 (CL), 0.5 (V1) | Mena T2; Song 2026; Ji 2025 (30% CL reduction) | Yes (secondary) |
| Residual 22.7% + 3.4 mg/L | Oda T2; Relouw T2 | Yes (secondary) |
| CrCl cap 150 | Mena T2 and Section 4.1; Tong 2026a | Yes (secondary) |
| SCr floor rule | Mena T2; van Os T1; Tong 2026b | Rule yes; age boundary no |
| N 1812 / 2765, age, weight, HD 335 | Oda T2; Ji T1; van Os T1 | Yes (secondary) |
| CrCl distribution 62 (4-150) | Oda T2 only | No (single source) |
| CG weight basis | Not stated in any source read. TBW claim (search summary of Oda 2023 AAC) not found in that article. IBW claim (DoseMeRx help page) could not be fetched. | **No** |
| CrCl handling in HD patients | Not found. Ji 2025 imputation was "based on data shared by the model's authors". | **No** |
| omega^2 convention, eta correlations | Not reported in any secondary source | **No** |
| Primary page and table numbers; erratum content | Paywalled (journals.lww.com returned 402) | **No** |
| Guideline Recs 1, 3, 8, 9, 12, 13, 14 | JPIDS executive summary (PMC7358040) Table 2 | Yes (authors' own summary) |
| Guideline IHD mg/kg doses; adult AKI AUC threshold; AJHP page numbers | Full guideline not accessible (OUP returned 403) | **No** |

## 11. Two-level log-linear AUC24 (second opinion, D-063)

`vancobayes/loglinear.py::two_level_auc` computes steady-state AUC24 from a peak and a trough without the
population model, so it can disagree with the Bayesian estimate when an input is wrong. The response carries it as
`two_level_auc` (REQ-065), and `auc_method_disagreement` warns when it is more than 30% from the Bayesian AUC24
median (REQ-066).

### 11.1 Sources

| Item | Source | How verified |
|---|---|---|
| Equations | Pai MP, Russo A, Novelli A, Venditti M, Falcone M. Simplified equations using two concentrations to calculate area under the curve for antimicrobials with concentration-dependent pharmacodynamics: daptomycin as a motivating example. *Antimicrob Agents Chemother.* 2014;58(6):3162-3167. doi:10.1128/AAC.02355-14, PMID 24663017, PMC4068499 | Full text read on PMC (2026-12-19): Materials and Methods, "Calculation of area under the curve", equations 1-5 and the text after them. Page number of that section UNVERIFIED (PMC HTML has no page breaks). |
| Vancomycin application | Pai MP, Neely M, Rodvold KA, Lodise TP. Innovative approaches to optimizing the delivery of vancomycin in individual patients. *Adv Drug Deliv Rev.* 2014;77:50-57. doi:10.1016/j.addr.2014.05.016, PMID 24910345 | Metadata (Crossref, PubMed) and Rybak 2020 ref 57. **Full text not read**: open access (CC BY-NC-ND) but ScienceDirect returned 403 to every automated route. Its own equation numbers and pages are UNVERIFIED. |
| Sampling conditions | Rybak 2020 (section 1), section "Therapeutic Monitoring", subsection "First-order PK analytic equations" | Article HTML on academic.oup.com read 2026-12-19: two timed steady-state concentrations, "a near steady-state, postdistributional peak (1 to 2 hours after end of infusion)", trough "within the same dosing interval (if possible)", equations "based in part on an original approach proposed by Begg, Barclay, and Duffull" and "modified by Pai and Rodvold" (ref 57 = Pai 2014 ADDR). No equations and no agreement threshold are given there. Page numbers UNVERIFIED. |

### 11.2 Equations

Times are hours from the start of the sampled dose: t_p peak, t_t trough, t_inf infusion duration, tau interval.

```
kel    = ln(C_p / C_t) / (t_t - t_p)                       Pai AAC 2014 eq 1 (Sawchuk-Zaske)
C_max  = C_p * exp(kel * (t_p - t_inf))                    back-extrapolated to the end of infusion
C_min  = C_t * exp(-kel * (tau - t_t))                     forward-extrapolated to the end of the interval
AUCtau = t_inf * (C_max + C_min) / 2 + (C_max - C_min) / kel    eq 5 (multiple doses)
AUC24  = AUCtau * 24 / tau
```

Eq 4 defines the first term as `0.5 * t' * (Cmax + Cmin)` with t' the infusion time, a linear trapezoid
over the infusion. The second term is the log-linear area from the end of infusion to the end of the interval. The
extrapolations are described in words after eq 5 ("extrapolated to the end of infusion using the Sawchuk-Zaske
method"). The `* 24 / tau` step is the steady-state definition of daily AUC. It is not in Pai AAC 2014, which used
q24h daptomycin.

### 11.3 Applicability

Each failed condition returns a reason and no number:

1. Two levels after the same dose. If several intervals hold two or more levels, the latest one is used, and in it the first level past distribution and the last level. A trough drawn before a dose and a peak after it are in different intervals and are not paired (Rybak: same interval). A level charted exactly at a dose start counts as the previous interval's trough.
2. The earlier level at least 1 h after the end of infusion (Rybak: postdistributional peak 1-2 h after infusion).
3. The later level within tau + 0.5 h of the dose start when no later dose was given (a later dose ends the interval anyway).
4. Levels at least 4 h apart (design choice, D-063).
5. Peak above trough.
6. Infusion shorter than the interval.
7. Steady state: the regular run (same dose and infusion, starts within 0.5 h of tau) ending at the sampled dose must reach >= 90% of steady state, 1 - exp(-kel * n * tau) with kel from the two levels (about 3.3 half-lives; design choice, D-063). Earlier different doses, such as a load, are not credited.
8. In the service only: the sampled regimen must equal the current regimen, so that both AUCs describe the same dosing.

### 11.4 Measured behaviour (computed here, not from a source)

- One-compartment data at true steady state: within 0.5% of dose * 24 / tau / CL (`tests/engine/test_loglinear.py`).
- Goti two-compartment data, noiseless, 80 doses, peak 1 h after infusion, trough at tau: +0.2% to +7.7% on 15 covariate and eta cases (q8h and q12h). The monoexponential fit misses the distribution phase. With q24h and a 1.5 h infusion the bias reached about +10%.
- 2000 simulated patients (`python -m validation.two_level_threshold`, macOS arm64): with residual error, log-linear vs true AUC24 MPE -6.0%, RMSE 25.1%; Bayesian MPE -0.4%, RMSE 22.7%.
