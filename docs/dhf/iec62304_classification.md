# Software Safety Classification (IEC 62304): VancoBayes

Document ID: DHF-SWC-001 · Version 0.1 · Date 2026-12-12 · Status: draft

Mock design history file for an educational portfolio project. Educational demo. Not for clinical use.

## 1. Scope and basis

This document assigns the IEC 62304:2006+A1:2015 software safety class to the VancoBayes software
system as it would be used under the hypothetical intended use in DHF-IU-001, and maps the lifecycle
activities that class requires to artifacts in this repository. The standard is paraphrased, not
quoted; clause applicability below reflects the author's reading of the amended standard and should
be confirmed against a licensed copy. The detailed hazard analysis (ISO 14971) is planned for phase 2
and will reference this document.

Software system: Python engine (`vancobayes/`), FastAPI service (`api/`), React web client (`web/`),
deployed together by `docker-compose.yml`. The system is classified as a whole; no segregation into
items of different class is claimed (section 5).

## 2. Classification rule (paraphrase of clause 4.3 as amended)

- Assume the software can fail (probability of software failure is taken as 1 for classification).
- **Class A** if the software cannot contribute to a hazardous situation, or if it can but the
  resulting risk is acceptable after risk control measures external to the software system.
- Otherwise, **Class B** if the worst credible resulting harm is non-serious injury, and **Class C**
  if it is death or serious injury.

The 2015 amendment introduced the explicit step of crediting risk control measures external to the
software system (for example, hardware, independent systems, clinical procedures) before deciding
whether the risk is acceptable; external measures can therefore lower the class.

## 3. Hazards relevant to classification

| ID | Software failure (examples) | Hazardous situation | Harm | Severity |
|---|---|---|---|---|
| H-01 | CL overestimated (model coding error, wrong covariate unit, CrCl error, mis-parsed time) | Regimen with high predicted PTA is in fact supratherapeutic; patient exposed to AUC24 well above 600 | Vancomycin-associated acute kidney injury, potentially requiring dialysis or causing lasting renal impairment | Serious |
| H-02 | CL underestimated or V overestimated | Subtherapeutic exposure during serious MRSA infection | Treatment failure, prolonged bacteremia, death | Serious (death possible) |
| H-03 | Loading dose computed from wrong weight or unit | Large under- or overdose at treatment start | As H-01 or H-02 | Serious |
| H-04 | Missing or suppressed warning (stale SCr, level during infusion, poor fit, out-of-population) | Clinician trusts an estimate built on invalid inputs | As H-01 or H-02 | Serious |
| H-05 | Uncertainty interval or PTA understated | Overconfidence; reduced monitoring | As H-01 or H-02 | Serious |
| H-06 | UI shows results of a previous patient or stale request | Dose chosen for wrong patient | As H-01 or H-02 | Serious |

Failures that produce obviously implausible output (e.g., AUC24 of 10 000) are likely to be caught;
the dangerous class is failures that produce plausible, moderately wrong numbers.

## 4. External risk control measures considered

| Measure | Independent of the software? | Effect | Limitation |
|---|---|---|---|
| Pharmacist or physician review before ordering | Yes | May catch implausible doses | Automation bias; the reviewer cannot reproduce the Bayesian estimate and is unlikely to detect a 30-50% error in CL |
| Prescriber order review and pharmacy verification against institutional dose limits | Yes | Catches doses outside usual ranges (e.g., > 4.5 g/day) | Plausible wrong doses fall within normal ranges |
| Follow-up vancomycin levels | Yes | Detects mis-exposure | Typically 24-72 h later; harm from H-02 in bacteremia or H-01 in borderline renal function can occur within that window; follow-up levels may themselves be interpreted with the same software |
| Daily serum creatinine monitoring | Yes | Detects AKI | Detects harm after onset; does not prevent it |
| Infusion pump dose limits | Yes | Prevent gross errors | Not relevant to plausible errors |

These measures reduce the probability of harm but do not reduce the severity, and none is designed
or validated specifically to detect errors in this software's output. Their effectiveness against
plausible, moderately wrong estimates cannot be demonstrated without clinical and usability data
that do not exist.

## 5. Determination

1. Can a hazardous situation arise from failure of the software? Yes (H-01 to H-06).
2. After external risk control measures, is the risk acceptable? Not demonstrated. Clinician review
   and follow-up monitoring are credited in the hazard analysis as risk reduction, but the
   manufacturer cannot show they make the residual risk acceptable for the dangerous failure mode
   (plausible wrong output).
3. Worst credible harm: serious injury or death (nephrotoxicity requiring renal replacement
   therapy; treatment failure in MRSA bacteremia).

**Resulting class: C.**

A Class B argument (crediting clinician review plus follow-up levels as making serious harm
improbable) is foreseeable and would require evidence such as usability testing showing that
pharmacists detect seeded wrong outputs, and clinical evidence that the monitoring interval
prevents serious harm. That evidence is out of scope for this project. No segregation is claimed:
the UI (`web/`) displays the doses and warnings, so a UI defect can cause H-04 or H-06, and the UI
is classified C together with the engine and API.

## 6. Lifecycle activities required for Class C and where this repository addresses them

Status key: **Exists** = in the repository at the date of this document; **Planned** = assigned in
`PLAN.md` but not yet written; **Gap** = required for Class C and not planned.

| 62304 clause | Activity | Repository artifact | Status |
|---|---|---|---|
| 4.1 | Quality management system | None; portfolio project without a QMS (ISO 13485) | Gap (acknowledged; out of scope) |
| 4.2 | Risk management per ISO 14971 | `docs/dhf/` hazard analysis mapped to code (regulatory phase 2) | Planned |
| 4.3 | Software safety classification | This document | Exists |
| 5.1 | Software development planning (lifecycle model, deliverables, verification, configuration and problem-resolution planning) | `PLAN.md` (phases, agents, repo layout, verification gates), `DECISIONS.md` | Exists (informal; no formal software development plan with all 5.1 subclauses) |
| 5.2 | Software requirements analysis, including risk control requirements | `docs/dhf/srs.md` REQ-001 to REQ-039; safety requirements REQ-001 to REQ-010 | Exists; re-verification of requirements after hazard analysis is Planned |
| 5.3 | Software architectural design, interfaces, SOUP requirements, segregation | `PLAN.md` repo layout and engine API; `api/openapi.yaml` (HTTP interface contract) | Partial; a dedicated architecture document and SOUP functional/performance requirements (5.3.3, 5.3.4) are Gap |
| 5.4.1 | Subdivide architecture into software units | Engine modules named in `PLAN.md` (`crcl`, `model`, `pk`, `estimation`, `regimen`, `service`) | Planned (code not yet written) |
| 5.4.2-5.4.4 (Class C) | Detailed design of each unit and its interfaces; verify detailed design | Function signatures in `PLAN.md`; `docs/pk_model_spec.md` (equations) | Partial; per-unit detailed design document is Gap |
| 5.5.1-5.5.3 | Unit implementation, verification process and acceptance criteria | pytest in `tests/engine/` with `@pytest.mark.req`; Vitest for `web/` units; ruff and mypy (`make lint`, `make typecheck`) | Planned (only `tests/conftest.py` and `tests/test_traceability.py` exist) |
| 5.5.4 (Class C) | Additional acceptance criteria (event sequence, data and control flow, fault handling, initialization, boundary conditions) | Boundary tests from REQ-002 to REQ-004 ranges; ODE cross-check and noiseless recovery (REQ-013 to REQ-018) | Planned; an explicit checklist mapping each 5.5.4 item to tests is Gap |
| 5.5.5 | Unit verification records | JUnit XML in `reports/` (`make test`) | Planned |
| 5.6 | Software integration and integration testing, regression | `tests/api/` (service against contract); CI in `.github/workflows/ci.yml` | Planned (CI workflow file exists; API tests not yet written) |
| 5.7 | Software system testing against requirements, regression, records | Playwright e2e in `web/e2e`; validation study `validation/report.md` (REQ-038, REQ-039); `scripts/traceability.py` REQ to test to status matrix (fails on gaps); independent verifier `VERIFICATION.md` | Planned (traceability script and its test exist) |
| 5.8 | Software release: known anomalies, archive, repeatable build | `docker-compose.yml`, `Makefile` (`make check`, `make up`), git tags; SBOM via `scripts/sbom.sh` | Partial; known-anomaly list and release record are Gap |
| 6 | Software maintenance process and plan | None | Gap |
| 7.1 | Analysis of software contributing to hazardous situations, including SOUP failure | Phase 2 hazard analysis mapped to code; SOUP list | Planned |
| 7.2-7.4 | Risk control measures, their verification, risk management of changes | Warnings and input validation (REQ-002 to REQ-010) traced to tests; change risk review | Planned; change-impact procedure is Gap |
| 8.1 | Configuration identification, including SOUP title, manufacturer and version | git repository; `pyproject.toml`, `web/package-lock.json`; SOUP list and SBOM (CycloneDX via `cyclonedx-bom`) | Partial: Python dependencies use minimum-version ranges (`>=`) in `pyproject.toml` and are not pinned; a lock file or SBOM capturing exact versions is Planned |
| 8.2-8.3 | Change control, configuration status accounting | git history; orchestrator-only commits (D-002, D-014) | Exists (informal; no change-request records) |
| 9 | Software problem resolution (reports, investigation, trend analysis, verification of fixes) | Phase 5 independent verification: findings fixed and re-checked in `VERIFICATION.md` | Planned for the verification cycle; a standing problem-report log is Gap |

## 7. Summary of gaps

The repository can show Class C-style evidence for requirements, traceability, unit and system
verification and configuration identification once phases 2-5 complete. It does not, and will not
within project scope, have: a QMS; a formal software development plan; per-unit detailed design;
a maintenance plan; a standing problem-resolution log; or pinned Python SOUP versions (unless added
in phase 2). These are recorded as known deviations for a portfolio project.
