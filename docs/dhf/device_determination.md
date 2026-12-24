# Device Determination Memo: VancoBayes

Document ID: DHF-DD-001 · Version 0.3 · Date 2026-12-23 · Status: draft

Mock design history file for an educational portfolio project. Educational demo. Not for clinical use.

## 1. Purpose and scope

This memo determines whether the hypothetical clinical version of VancoBayes, labeled as in
DHF-IU-001, is a device software function or Non-Device Clinical Decision Support (CDS) under
section 520(o)(1)(E) of the Federal Food, Drug, and Cosmetic Act (FD&C Act). It is a portfolio
exercise written by the developer, not a legal opinion and not an FDA determination. The actual
software in this repository is an educational demo that is not intended for clinical use and is
therefore not marketed for any purpose identified in section 201(h).

## 2. Source relied upon

| Item | Value (verified from the downloaded PDF and FDA landing page on 2026-12-12) |
|---|---|
| Title | Clinical Decision Support Software: Guidance for Industry and Food and Drug Administration Staff |
| Status | Final guidance (nonbinding recommendations) |
| Issue date | January 29, 2026; the cover page states it supersedes the version issued January 6, 2026 |
| Docket | FDA-2017-D-6569 |
| Length | 27 pages |
| PDF | https://www.fda.gov/media/109618/download |
| Landing page | https://www.fda.gov/regulatory-information/search-fda-guidance-documents/clinical-decision-support-software |

The guidance history table (p. 27) records the January 2026 revision as issued under Level 2
procedures, with a "Minor correction on p.13 & 14 to delete reference to time-critical
decision-making for alignment with January 6, 2026, update." The January 6, 2026 version and the
September 2022 version were not reviewed for this memo; statements below rest only on the
January 29, 2026 text. Page numbers refer to the printed page numbers of that PDF. Quotations are
verbatim; everything else is paraphrase.

**Gap:** the guidance contains no example addressing an HCP-facing drug-dosing calculator,
pharmacokinetic model or Bayesian estimation. The only dose-calculation example (section V.C,
example 28, p. 25) is a patient-facing bolus insulin calculator, which fails Criterion 3 because it
is not intended for an HCP and Criterion 4 because it supports time-critical decision-making. The
analysis below reasons by analogy from the general interpretation and the nearest examples.

## 3. Software functions assessed

The product is assessed function by function, consistent with the guidance's reference to multiple
function device products (p. 5).

| ID | Function | SRS |
|---|---|---|
| F1 | Cockcroft-Gault CrCl, IBW, AdjBW from entered covariates | REQ-011, REQ-012 |
| F2 | MAP Bayesian estimation of individual PK parameters from a population model, dosing history and 0-10 measured vancomycin levels, with uncertainty from sampling-importance-resampling of the exact posterior, using an inflated Laplace approximation as the proposal | REQ-016 to REQ-021 |
| F3 | Steady-state AUC24, peak, trough and PTA for the current regimen; concentration-time curve; paired 24/48-hour no-additional-dose and user-proposed-regimen forecast | REQ-015, REQ-021, REQ-030, REQ-070 |
| F4 | Ranked list of up to 12 candidate maintenance regimens with PTA | REQ-022 to REQ-024 |
| F5 | Single weight-based loading-dose suggestion with rationale | REQ-025 |
| F6 | Data-quality and population warnings | REQ-005 to REQ-010 |

## 4. Criterion-by-criterion analysis

All four criteria must be met for a function to be Non-Device CDS (p. 7).

### Criterion 1: not intended to acquire, process, or analyze a medical image, a signal from an IVD, or a pattern or signal from a signal acquisition system (pp. 7-9)

Inputs are manually entered demographics, a serum creatinine result, a dosing record and up to ten
vancomycin serum concentration results. No images, waveforms or instrument-level signals are
acquired.

- The guidance treats the electrochemical or photometric response of an assay as a "signal", and
  software that turns that response into a clinical test result as failing Criterion 1 (p. 8).
  VancoBayes consumes finished, reported results, not assay responses.
- "FDA interprets the term pattern in this provision to refer to multiple, sequential, or repeated
  measurements of a signal or from a signal acquisition system." By contrast, "discrete, episodic,
  or intermittent point-in-time physiological measurements (e.g., routine vital signs obtained at
  discrete clinical encounters) generally do not, by themselves, constitute a pattern." (p. 8)
- "A single, discrete test or measurement result that is clinically meaningful (e.g., a blood
  glucose lab test result) is medical information, while a more continuous sampling of the same
  information (e.g., continuous glucose monitor readings) is a pattern/signal." FDA acknowledges "a
  continuum between a single sample and a continuous sample" (p. 10).

**Residual uncertainty.** F2 jointly analyzes several serial lab results over time to estimate a
physiological quantity. Two device examples classify serial measurements as a pattern: example 30
("serial cardiac troponin readings over 24 hours to estimate the size of a myocardial infarction",
p. 25) and examples 20-21 (five sequential RR intervals, "due to the sampling frequency", p. 24).
Vancomycin levels are typically one to four discrete draws per dosing course, ordered episodically,
which is closer to the "discrete, episodic, or intermittent" language than to troponin series
drawn specifically to characterize a time course. The cap of ten levels (`api/openapi.yaml`) keeps
the input sparse.

**Assessment:** F1, F3-F6 meet Criterion 1. F2 probably meets Criterion 1, with material
uncertainty given example 30; this would be a topic for a Pre-Submission.

### Criterion 2: intended to display, analyze, or print medical information about a patient or other medical information (pp. 9-10)

The inputs are demographics and lab results of the kind the guidance lists as patient-specific
medical information (p. 9). Results from IVD tests "when used in a manner consistent with the
FDA-required labeling" are generally medical information if Criterion 1 is met (p. 9). The
population model is a peer-reviewed publication and the AUC target comes from a consensus guideline,
both within "other medical information" (pp. 9-10).

**Assessment:** met for all functions, contingent on Criterion 1.

### Criterion 3: intended to support or provide recommendations to an HCP about prevention, diagnosis, or treatment (pp. 10-14)

The guidance interprets Criterion 3 to describe software that (p. 13):

> a) Provides condition-, disease-, and/or patient-specific information and options to an HCP to
> enhance, inform and/or influence a health care decision;
> b) Does not provide a specific preventive, diagnostic, or treatment output or directive; and
> c) Is not intended to replace or direct the HCP's judgment.

It states that where a function "provides a specific preventive, diagnostic or treatment output or
directive, the software function fails Criterion 3" (p. 10), but that "If only one option is
clinically appropriate and the software function otherwise meets all criteria under section
520(o)(1)(E), FDA intends to exercise enforcement discretion" (pp. 10-11). A "Prioritized list of
preventive, diagnostic or treatment options" can meet Criterion 3 (p. 13). Risk estimates for an
HCP to consider (e.g., 90-day postoperative mortality, p. 12) fall within the enforcement-discretion
examples.

| Function | Assessment |
|---|---|
| F1 CrCl | Patient-specific information that informs a decision; resembles a routine clinical calculation. Meets. |
| F2, F3 PK estimates, AUC24, curve and forecast | Patient-specific quantitative estimates presented for the HCP to interpret, analogous to the risk-estimate examples (p. 12). The forecast compares no additional doses with a regimen entered by the user and gives no administer/withhold directive. Probably meets. |
| F4 Ranked regimens | Matches "prioritized list of ... treatment options" (p. 13). Meets as designed, provided the UI does not present the top row as the dose to give. Ranking by PTA with a numeric probability invites selection of row 1; this is a human-factors question rather than a Criterion 3 failure on the text. |
| F5 Loading dose | Produces one specific dose (mg) for a specific patient: a "specific ... treatment output" (p. 10). Fails Criterion 3 on its face. The enforcement-discretion statement for a single clinically appropriate option applies only if the function "otherwise meets all criteria", including Criterion 4. |
| F6 Warnings | Data-quality notifications to the HCP, comparable to the flagging examples (p. 18, example 6.b). Meets. |

### Criterion 4: intended to enable the HCP to independently review the basis for the recommendations (pp. 14-16)

FDA recommends (p. 14-15) that the software or labeling: (a) state intended use, HCP user and
patient population; (b) identify required inputs with instructions and data-quality requirements;
(c) give a plain-language description of algorithm development and validation, including (i) the
general approach (listing "statistical modeling" as an example), (ii) the data relied upon so the
HCP can judge representativeness, and (iii) "results from clinical studies conducted to validate
the algorithm/recommendations"; and (d) provide patient-specific information and knowns/unknowns
(e.g., missing or unexpected inputs).

Two further factors are considered: the level of automation and the time-critical nature of the
decision (p. 15). "Automation bias is the propensity of humans to over-rely on a suggestion from an
automated system." (p. 15) And: "FDA does not consider software functions intended for a critical,
time-sensitive task or decision to meet Criterion 4, because an HCP is unlikely to have sufficient
time to independently review the basis of the recommendations." (p. 14)

| Recommendation | Current design | Assessment |
|---|---|---|
| (a) Intended use, user, population | DHF-IU-001; banner; not time-critical for maintenance dosing | Met for F1-F4, F6. F5 (loading dose) is often given at treatment start in septic patients, which can be time-sensitive. |
| (b) Inputs and data quality | Inputs and units named in UI and contract; range checks and warnings (REQ-002 to REQ-009) | Largely met; plain-language instructions on obtaining inputs are planned labeling. |
| (c)(i) Approach | Model-info drawer shows citation, parameter table, IIV and residual error (REQ-027, REQ-033) | Partially met. No plain-language explanation of MAP estimation, the Laplace and importance-resampling steps or how PTA is computed is planned in the SRS. |
| (c)(ii) Data relied upon | Studied population ranges shown via model file | Partially met; cohort demographics (sex, ethnicity, sites) not presented. |
| (c)(iii) Clinical validation results | Simulation-estimation study only (REQ-039), including one paired V1 parameter-misspecification arm (REQ-068); it does not validate 24/48-hour forecasts or proposed regimens; some parameters remain UNVERIFIED | **Not met.** No clinical validation of the algorithm or this implementation exists. |
| (d) Patient-specific knowns/unknowns | Observed vs predicted levels, prior vs posterior curve, 90% intervals, warnings, and explicitly labeled no-dose versus user-proposed forecast scenarios | Largely met; the forecast assumes unchanged PK and renal function and is labeled as a projection, not a directive. |
| Level of automation | The pharmacist can check CrCl, the curve fit and AUC = daily dose / CL by hand, but cannot reproduce the posterior mode, its uncertainty or PTA without equivalent software | The basis (model, priors, data) is reviewable; the computation is not independently reproducible at the point of care. The guidance asks for understanding of the basis, not reproduction, so this weighs against but does not by itself fail Criterion 4. |

**Assessment:** not met as currently designed, principally because of (c)(iii) and the incomplete
plain-language description in (c)(i)-(ii). This is consistent with device examples 31 and 32
(pp. 25-26), where missing validation detail and key-variable information led to failure of
Criterion 4 despite a non-time-critical use.

## 5. Determination

The hypothetical clinical VancoBayes is a **device software function**. Each output is intended for
an HCP and is built from medical information, and the ranked regimen list is the kind of
prioritized option list that Criterion 3 accepts. Two things keep it from being Non-Device CDS: the
loading-dose output is a specific treatment output that fails Criterion 3, and the product as
designed does not let the HCP independently review the basis of its recommendations (Criterion 4),
chiefly because it lacks clinical validation results and a plain-language description of the
Bayesian method. Analysis of serial vancomycin levels also carries a smaller, unresolved
Criterion 1 risk (by analogy to example 30). Because the functions share one estimation core, F2-F5
are treated as device functions; F1 and F6 could be argued to be Non-Device CDS under the multiple
function approach but are regulated with the rest for simplicity.

## 6. Design changes that could plausibly support a Non-Device CDS position

| Change | Criterion addressed |
|---|---|
| Replace the single loading dose with the guideline's mg/kg range and source, or remove it | 3 |
| Present regimens as an unranked or neutrally ordered option table with the PTA and AUC24 interval for each, and labeling that no option is a directive | 3, automation bias |
| Add a plain-language "How this estimate was made" panel: population prior, how each level shifted the estimate, the meaning of the 90% interval and PTA | 4(c)(i), 4(d) |
| Show model development cohort characteristics and known limitations | 4(c)(ii) |
| Perform and summarize clinical validation (prediction error of AUC24 or next-level prediction against observed levels in an independent cohort), including subgroups (HD, obesity, AKI) | 4(c)(iii) |
| Resolve every UNVERIFIED model parameter against the source publication | 2, 4(c) |
| Label as not for time-critical use; exclude initial empiric dosing in shock | 4(a) |
| Usability testing of whether pharmacists can explain the basis of an output | 4 (p. 15 notes usability testing may be needed) |
| Keep the cap on number of levels and document that inputs are discrete reported lab results | 1 |

Even with all changes, Criterion 1 (example 30) and the reproducibility of Bayesian computations
would remain judgment calls; a Pre-Submission (Q-Sub) or a 513(g) request for information would be
the way to resolve them.

## 7. Regulatory pathway if a device

Information below was retrieved from openFDA (classification and 510(k) endpoints, data last
updated 2026-11-30) on 2026-12-12.

| Item | Finding | Status |
|---|---|---|
| Candidate product code NDC | "Calculator, Drug Dose", Class II, 510(k), regulation number 868.1890 | Verified in openFDA classification |
| Candidate product code PHY | "Sparse Sample Pk Profile And Dosing Software", definition "To estimate PK profile and dosing calculation.", Class II, 510(k), regulation number 868.1890 | Verified in openFDA classification; no 510(k) records returned for PHY |
| 21 CFR 868.1890 | Section title "Predictive pulmonary-function value calculator", Class II | Seen only via a secondary mirror of the CFR; eCFR could not be reached. The mismatch between the regulation title and these product codes should be confirmed with FDA |
| Possible predicates (code NDC) | K864121 Pharmatrol, Inc., "Pharmacokinetics Software System (PPS)", SE 1986-12-10; K851573 Abbott Laboratories, "Abbott Pharamacokinetics Systems" [sic], SE 1986-01-08; K011571 The RX Files Corp., "TRXF Intelligent Dosing System (IDS) - Dosing Calculator Suite", SE 2001-08-09 | Clearance records verified; intended use and technology of each **unverified** (no summaries reviewed). Suitability as predicates for a Bayesian vancomycin AUC tool is doubtful given age and likely technological differences |
| Commercial Bayesian vancomycin dosing products | Searches of the 510(k) database by applicant or device name for InsightRX, DoseMe and PrecisePK, and by device name for "vancomycin" and "bayesian", returned no dosing software | Regulatory status of these products **unverified**; absence from 510(k) results may reflect a Non-Device CDS position, a different name, or another pathway |

**Likely pathway:** Class II 510(k) under product code NDC or PHY if a predicate with the same
intended use and comparable technology can be established; otherwise De Novo. Submission content
would follow FDA's software documentation and cybersecurity expectations, with clinical performance
data (prediction error against observed concentrations) as the main evidence. A Pre-Submission is
recommended before either route to confirm the product code, predicate strategy and Criterion 1
question.
