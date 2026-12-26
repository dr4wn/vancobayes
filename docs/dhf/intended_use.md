# Intended Use and Indications for Use: VancoBayes

Document ID: DHF-IU-001 · Version 0.9 · Date 2026-12-26 · Status: draft

Mock design history file for an educational portfolio project. Educational demo. Not for clinical use.

## 0. Status of the actual product

VancoBayes as built in this repository is an **educational demonstration**. It is not a medical
device, has not been cleared, approved or authorized by FDA or any other regulator, has not been
clinically validated, and must not be used to make decisions about any real patient. Some model
parameter values may be marked UNVERIFIED in `vancobayes/model_goti2018.json` (surfaced by
`/api/model` and the model-info drawer, REQ-027, REQ-033). Every screen and API response carries the
statement "Educational demo. Not for clinical use." (REQ-001).

Sections 1 to 8 are written as the labeling of a hypothetical Software as a Medical Device (SaMD)
version of the product, so that the remaining DHF documents (device determination DHF-DD-001,
software safety classification DHF-SWC-001, hazard analysis, SRS DHF-SRS-001) have a defined
intended use to trace to.

## 1. Intended use statement

VancoBayes is a stand-alone software application intended for use by licensed health care
professionals experienced in vancomycin therapeutic drug monitoring to estimate an individual adult
patient's vancomycin pharmacokinetic parameters and steady-state 24-hour area under the
concentration-time curve (AUC24), using a published population pharmacokinetic model, the patient's
covariates, dosing history and measured vancomycin serum concentrations, and to display candidate
intravenous maintenance regimens with their predicted probability of attaining a user-selected AUC24/MIC
target. The output is intended to inform, not replace, the clinician's dosing decision.
After an estimate, the application can also compare a user-proposed future intermittent regimen with
no additional doses over an explicit 24- and 48-hour horizon. This educational what-if projection
is not a recommendation to administer or withhold a dose.

## 2. Indications for use

VancoBayes is indicated to support intravenous vancomycin dose individualization in hospitalized
adults (18 years and older), including patients receiving intermittent hemodialysis, who are being
treated for suspected or confirmed serious infections for which AUC24-guided dosing is recommended
(for example, serious methicillin-resistant *Staphylococcus aureus* infections, with a default target
AUC24 of 400-600 mg·h/L assuming MIC 1 mg/L, per the 2020 ASHP/IDSA/PIDS/SIDP consensus guideline).

## 3. Intended users

| Attribute | Requirement |
|---|---|
| Profession | Clinical pharmacists and physicians licensed to prescribe or adjust vancomycin therapy |
| Training | Experience with vancomycin TDM and basic pharmacokinetic concepts (clearance, volume, half-life, AUC, steady state); understanding of Bayesian estimation at the level of "population prior updated by measured levels" |
| Not intended for | Patients, caregivers, students without supervision, nurses or technicians acting without a prescriber's or pharmacist's review |

## 4. Intended patient population

The intended population is bounded by the population in which the underlying model (Goti et al.,
Ther Drug Monit 2018; full citation in `docs/pk_model_spec.md`) was developed. Input ranges accepted
by the software are given in `api/openapi.yaml` (REQ-002); an `outside_population` warning is raised
when weight or model CrCl lies outside the studied range recorded in the model file (REQ-008).
No age or SCr population warning exists: the accepted age range (18-100 years) lies within the
studied range (17-101), and no SCr range was published. The weight and CrCl checks cover only the
extremes (weight below 33 kg, model CrCl below 4 mL/min), so users must apply the exclusions below
themselves (DHF-HA-001 HZ-09, NI-06).

**Included:** hospitalized adults aged 18 years or older, with or without intermittent hemodialysis,
receiving intermittent intravenous vancomycin infusions.

**Excluded (outside intended use):**

| Exclusion | Reason |
|---|---|
| Patients < 18 years, neonates | Model developed in adults (D-013); software rejects age < 18 |
| Continuous renal replacement therapy (CRRT), peritoneal dialysis, sustained low-efficiency dialysis | Model covariate represents intermittent hemodialysis only |
| Extracorporeal membrane oxygenation (ECMO), cardiopulmonary bypass during the dosing period | Altered volume and clearance not represented in the model |
| Pregnancy | Not represented in model population |
| Unstable renal function that the model cannot represent (for example rapidly rising or falling SCr, oliguric AKI, renal recovery) | Model uses a single SCr and assumes renal function constant over the dosing history; a `stale_scr` warning (REQ-006) covers only SCr age, not trajectory |
| Burns, cystic fibrosis, augmented renal clearance states not reflected by SCr (e.g., severe sarcopenia, spinal cord injury) | Cockcroft-Gault and the model covariate relationships are unreliable |
| Non-intravenous or non-systemic routes (oral, intrathecal, intraventricular, intraperitoneal) | Outside model |
| Continuous-infusion maintenance regimens | Recommendations cover intermittent infusions only (REQ-022) |

## 5. Use environment

- Inpatient hospital setting; typical users are pharmacists in a central or unit-based pharmacy and
  prescribers on the ward.
- Desktop or laptop web browser on a hospital network; data are entered manually (no EHR interface,
  no connection to laboratory instruments).
- Decisions supported are **not time-critical**: the software is intended for planning maintenance
  dosing and dose adjustment after levels result, a task performed over hours, with time for review
  of the basis of the output. It is not intended for emergency, resuscitation or bedside
  time-pressured use.

## 6. Inputs (with data-quality requirements)

| Input | Requirement |
|---|---|
| Age, sex, total body weight, height | Current, measured values; weight in kg, height in cm |
| Serum creatinine and collection time | mg/dL (not µmol/L); should be drawn within 48 h of the latest dose or level (REQ-006) |
| Intermittent hemodialysis | Required yes/no, no default (REQ-005) |
| Dosing history | Actual administration start times, doses in mg (doses < 100 mg rejected as probable gram entries, REQ-003), infusion durations as given, not as ordered |
| Measured vancomycin levels (0-10) | mg/L from a legally marketed vancomycin assay, with actual draw times; levels drawn during an infusion are flagged (REQ-007) |
| Target | AUC24 range (default 400-600 mg·h/L) and MIC (default 1 mg/L) |
| Optional what-if forecast | Explicit forecast start at or after the recorded history; user-entered proposed dose, first-dose time, interval, infusion duration and count (REQ-070) |

## 7. Outputs

- Cockcroft-Gault CrCl with weight basis shown (REQ-011, REQ-012).
- Individual CL, V1, Q, V2, Vss and half-life (MAP estimate, population typical value, 90% interval)
  (REQ-021).
- Current-regimen steady-state AUC24 with 90% interval, peak, trough, probability of target
  attainment (PTA) (REQ-021). Current and candidate schedules show the fractions of steady-state
  AUC24/MIC draws below, within and above target (REQ-074). With no measured levels these use the prior.
  They do not predict the probability of toxicity or treatment success.
- Concentration-time curve: posterior median, 90% band, prior prediction, observed levels, target
  band (REQ-030).
- A list of up to 12 candidate maintenance regimens ranked by PTA, each with predicted AUC24, peak,
  trough and flags (REQ-022, REQ-023). Up to three options can be compared with the inferred current
  schedule at steady state (REQ-073). Changes describe differences in displayed estimates, not observed
  responses. These intervals describe each regimen separately and do not quantify the uncertainty of a difference.
- A weight-based loading-dose suggestion with its guideline rationale (REQ-025).
- Warnings: out-of-population inputs, levels during infusion, stale SCr, dialysis/SCr mismatch, poor
  fit, prior-only estimate (REQ-005 to REQ-010).
- A per-estimate provenance record with application version, build commit, canonical model-text and normalized-request
  SHA-256 digests, and the sampling seed (REQ-069). The record identifies the calculation; reproducing
  it also requires the same locked numerical environment (D-060, D-066).
- When requested, paired no-additional-dose and user-proposed-regimen projections over 24 and 48
  hours, with posterior median and 90% intervals for concentration and interval AUC (REQ-070).
- A printable educational note containing the accepted inputs, assumptions, key estimate, every warning,
  model citation and provenance, plus a completed forecast when present (REQ-071). It repeats the disclaimer
  in the body and as a watermark and is not a prescription, medication order or clinical recommendation.

## 8. Contraindications, warnings and limitations

**Contraindications:** use in any patient listed in section 4 exclusions; use by non-HCP users.

**Warnings:**

1. The output is an estimate from a statistical model. The clinician remains responsible for the
   dose. Review the inputs, the fit of the curve to the measured levels and all warnings before
   acting.
2. Errors in dose times, draw times or units produce plausible-looking but wrong estimates. A
   `poor_fit` warning (REQ-009) is not raised for every such error.
3. With no levels, results reflect the population prior only (REQ-010, REQ-020) and individual
   variability is large; obtain levels.
4. Renal function changes after the SCr used invalidate the prediction. Forecasts assume the same
   pharmacokinetics and renal function for 48 hours; re-run with new SCr and levels.
5. Do not rely on the software for loading doses in time-critical situations (e.g., septic shock);
   follow institutional protocol.
6. Recommended regimens are limited to 250-3000 mg doses at q8h/q12h/q24h/q48h with practicality
   limits (D-011, REQ-023); an appropriate regimen may lie outside this set.
7. Monitor serum creatinine and repeat levels per institutional protocol regardless of the
   predicted AUC24.
8. Users enter or copy a what-if regimen and review timing before submission. The application does not direct the user to give or
   withhold a dose, and the forecast has not been validated against independent observed outcomes.
9. Printing does not turn an educational estimate into an authorized order or patient record. Verify the
   source data and use validated institutional systems. Printing is unavailable while inputs are stale or
   a calculation is pending; long histories may use more than one page rather than omit safety information.

**Limitations:** single published population model; no clinical validation of this implementation
has been performed (validation in this repository is simulation-estimation only, REQ-039 and REQ-068);
the simulation study does not evaluate 24/48-hour forecast accuracy or proposed regimens; performance
in subpopulations underrepresented in the model development cohort is unknown.
