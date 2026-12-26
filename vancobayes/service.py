"""Builds the openapi EstimateResponse from an EstimateRequest-shaped dict."""

from __future__ import annotations

import math
from copy import deepcopy
from datetime import UTC, datetime, timedelta
from typing import Any

import numpy as np
import numpy.typing as npt
from scipy.integrate import trapezoid

from .crcl import cockcroft_gault
from .estimation import estimate
from .loglinear import two_level_auc
from .model import load_model, omega2
from .pk import FloatArray, Params, conc_2cmt, conc_2cmt_grid, macro_constants, ss_conc_2cmt
from .provenance import estimate_provenance
from .regimen import _interval, loading_dose, optimize, target_probabilities

DISCLAIMER = "Educational demo. Not for clinical use."
DEFAULT_SEED = 20240101
DEFAULT_SAMPLES = 1000
MAX_GRID_BASE = 450  # plus dose/level/window points, stays under ~600
MIN_GRID_STEP_H = 0.1
FORECAST_HORIZON_H = 48.0
FORECAST_GRID_STEP_H = 0.1
STALE_SCR_BEFORE_H = 48.0
STALE_SCR_AFTER_H = 24.0
EXTRAPOLATION_H = 96.0
POOR_FIT_IWRES = 3.0
HD_LOW_SCR = 2.0
NON_HD_HIGH_SCR = 6.0
LLOQ_MG_L = 2.0
ATYPICAL_ETA_SD = 2.5
BMI_RANGE = (15.0, 50.0)
DOSE_RATIO_CHECK = 4.0
MIN_DOSE_GAP_H = 4.0
TARGET_UNREACHABLE_PTA = 0.25
AUC_METHOD_DISAGREEMENT = 0.30  # D-063: ~3% false alarms on simulated, correctly entered steady-state pairs


def _parse(t: datetime | str) -> datetime:
    return datetime.fromisoformat(t) if isinstance(t, str) else t


def _utc_naive(t: datetime | str) -> datetime:
    """UTC-naive; naive inputs are taken as UTC."""
    t = _parse(t)
    return t.astimezone(UTC).replace(tzinfo=None) if t.tzinfo else t


def _warning(code: str, severity: str, message: str, field: str | None = None) -> dict[str, Any]:
    return {"code": code, "severity": severity, "message": message, "field": field}


def _population_warnings(model: dict[str, Any], pat: dict[str, Any], crcl_model: float) -> list[dict[str, Any]]:
    pop = model["studied_population"]
    checks = [
        ("age_years", "Age", float(pat["age_years"]), "years", "patient.age_years"),
        ("weight_kg", "Weight", float(pat["weight_kg"]), "kg", "patient.weight_kg"),
        ("scr_mg_dl", "SCr", float(pat["scr_mg_dl"]), "mg/dL", "patient.scr_mg_dl"),
        ("crcl_ml_min", "Model CrCl", crcl_model, "mL/min", "patient.scr_mg_dl"),
    ]
    out = []
    for key, label, value, unit, field in checks:
        rng = pop.get(key)
        if not rng or rng.get("min") is None or rng.get("max") is None:
            continue
        if not rng["min"] <= value <= rng["max"]:
            out.append(_warning(
                "outside_population", "warning",
                f"{label} {value:.4g} {unit} is outside the studied population range "
                f"({rng['min']}-{rng['max']} {unit}); predictions are extrapolated.", field))
    return out


def _forecast_scenario(grid: FloatArray, doses: FloatArray, ps: Params, start_h: float) -> dict[str, Any]:
    """Posterior concentration and interval-AUC summaries on one shared forecast grid."""
    c_s = conc_2cmt_grid(grid, doses, *ps)
    med, p05, p95 = np.percentile(c_s, [50, 5, 95], axis=0)
    rel = grid - start_h

    def auc(horizon_h: float) -> dict[str, float]:
        window = rel <= horizon_h + 1e-12
        return _interval(trapezoid(c_s[:, window], grid[window], axis=1))

    return {
        "concentration_median": med.tolist(),
        "concentration_p05": p05.tolist(),
        "concentration_p95": p95.tolist(),
        "auc_0_24": auc(24.0),
        "auc_0_48": auc(48.0),
    }


def _build_forecast(
    forecast: dict[str, Any], t0: datetime, doses: FloatArray, post: Any,
) -> dict[str, Any]:
    """Paired no-additional-dose and proposed-regimen projections from the fitted posterior."""
    start_dt = _utc_naive(forecast["start_time"])
    start_h = (start_dt - t0).total_seconds() / 3600.0
    proposed = forecast["proposed_regimen"]
    first_dt = _utc_naive(proposed["first_dose_time"])
    first_h = (first_dt - t0).total_seconds() / 3600.0
    interval_h = float(proposed["interval_h"])
    count = int(proposed["number_of_doses"])
    starts = first_h + interval_h * np.arange(count, dtype=float)
    end_h = start_h + FORECAST_HORIZON_H
    active_starts = starts[starts < end_h]
    proposed_doses = np.column_stack([
        active_starts,
        np.full(len(active_starts), float(proposed["dose_mg"])),
        np.full(len(active_starts), float(proposed["infusion_duration_h"])),
    ])
    rel_boundaries = [0.0, 24.0, FORECAST_HORIZON_H]
    for s in active_starts:
        rel_boundaries.extend((s - start_h, s - start_h + float(proposed["infusion_duration_h"])))
    rel_grid = np.unique(np.concatenate([
        np.arange(0.0, FORECAST_HORIZON_H, FORECAST_GRID_STEP_H),
        np.asarray(rel_boundaries),
    ]))
    rel_grid = rel_grid[(rel_grid >= 0.0) & (rel_grid <= FORECAST_HORIZON_H)]
    grid = start_h + rel_grid
    ps = Params(*(post.samples[:, i : i + 1] for i in range(4)))
    proposed_history = np.vstack([doses, proposed_doses]) if len(proposed_doses) else doses
    no_dose = _forecast_scenario(grid, doses, ps, start_h)
    with_proposal = _forecast_scenario(grid, proposed_history, ps, start_h)

    def iso(dt: datetime) -> str:
        return dt.replace(tzinfo=UTC).isoformat()

    return {
        "start_time": iso(start_dt),
        "time_h": rel_grid.tolist(),
        "recorded_doses": [
            {
                "dose_mg": float(dose_mg),
                "start_time": iso(t0 + timedelta(hours=float(start))),
                "infusion_duration_h": float(duration),
            }
            for start, dose_mg, duration in doses
        ],
        "no_additional_doses": no_dose,
        "proposed_regimen": {
            "dose_mg": float(proposed["dose_mg"]),
            "first_dose_time": iso(first_dt),
            "interval_h": interval_h,
            "infusion_duration_h": float(proposed["infusion_duration_h"]),
            "number_of_doses": count,
            "dose_start_times": [iso(t0 + timedelta(hours=float(start))) for start in starts],
            **with_proposal,
        },
    }


def run_estimate(req: dict[str, Any]) -> dict[str, Any]:
    """Full estimate: CrCl, MAP/Laplace posterior, current regimen, curve, warnings, recommendations.

    auc24_last_24h integrates the posterior-median curve from max(0, t_end - 24) to t_end, where
    t_end is the last event (last dose end or last level); shorter than 24 h if t_end < 24.
    """
    model = load_model()
    pat = req["patient"]
    opts = req.get("options") or {}
    tg = model["targets"]
    basis = opts.get("crcl_weight_basis", "actual")
    low = float(opts.get("target_auc_low", tg["auc24_low"]))
    high = float(opts.get("target_auc_high", tg["auc24_high"]))
    mic = float(opts.get("mic_mg_l", tg["mic_mg_l"]))
    n_samples = int(opts.get("n_samples", DEFAULT_SAMPLES))
    seed = int(opts.get("seed", DEFAULT_SEED))
    dialysis = bool(pat["on_hemodialysis"])
    scr = float(pat["scr_mg_dl"])

    first = _parse(min(req["doses"], key=lambda d: _utc_naive(d["start_time"]))["start_time"])
    t0 = _utc_naive(first)

    def hours(t: datetime | str) -> float:
        return (_utc_naive(t) - t0).total_seconds() / 3600.0

    # column 3 = request index, for warning messages and fields
    doses = np.array(sorted(
        (hours(d["start_time"]), float(d["dose_mg"]), float(d["infusion_duration_h"]), i)
        for i, d in enumerate(req["doses"])))
    dose_idx = doses[:, 3].astype(int)
    doses = doses[:, :3]
    req_levels = req.get("levels") or []
    levels = np.array([(hours(lv["time"]), float(lv["concentration_mg_l"])) for lv in req_levels]).reshape(-1, 2)
    t_obs, y_obs = levels[:, 0], levels[:, 1]
    has_levels = len(levels) > 0

    crcl = cockcroft_gault(float(pat["age_years"]), pat["sex"], float(pat["weight_kg"]),
                           float(pat["height_cm"]), scr, basis, model)
    crcl_model = crcl["crcl_model_ml_min"]
    covariates = {"crcl_model": crcl_model, "weight_kg": float(pat["weight_kg"]), "dialysis": dialysis}
    post = estimate(model, covariates, doses, levels, n_samples, seed)
    s = post.samples
    cl_s = s[:, 0]
    ps = Params(*(s[:, i : i + 1] for i in range(4)))

    # current regimen: last dose, interval from last two starts
    last_start, dose_mg, tinf = (float(v) for v in doses[-1])
    tau = 24.0 if len(doses) == 1 else max(0.5, round((last_start - doses[-2, 0]) * 2) / 2)
    ratio = dose_mg * 24.0 / tau / cl_s / mic
    peak, trough = np.median(ss_conc_2cmt(np.array([min(tinf, tau), tau]), dose_mg, tau, tinf, ps), axis=0)

    # curve grid with exact dose boundaries, level times and AUC window ends
    t_end = float(max((doses[:, 0] + doses[:, 2]).max(), t_obs.max() if has_levels else 0.0))
    t_max = max(t_end, last_start + tau) + tau
    step = max(MIN_GRID_STEP_H, t_max / MAX_GRID_BASE)
    w0 = max(0.0, t_end - 24.0)
    grid = np.unique(np.concatenate([
        np.arange(0.0, t_max, step), [t_max, w0, t_end], doses[:, 0], doses[:, 0] + doses[:, 2], t_obs]))
    grid = grid[(grid >= 0) & (grid <= t_max)]
    c_s = conc_2cmt_grid(grid, doses, *ps)
    med, p05, p95 = np.percentile(c_s, [50, 5, 95], axis=0)
    prior_curve = conc_2cmt(grid, doses, *post.typical)
    win = (grid >= w0) & (grid <= t_end)
    auc_last = float(trapezoid(med[win], grid[win]))

    # parameters
    def derived(p: Params) -> list[Any]:
        _, beta, _, _ = macro_constants(*p)
        return [p.CL, p.V1, p.Q, p.V2, p.V1 + p.V2, math.log(2) / beta]

    names = [("CL", "L/h"), ("V1", "L"), ("Q", "L/h"), ("V2", "L"), ("Vss", "L"), ("half_life", "h")]
    map_v, typ_v = derived(post.map_params), derived(post.typical)
    samp_v = derived(Params(*(s[:, i] for i in range(4))))
    parameters = [
        {"name": n, "unit": u, "map": float(m), "typical": float(ty),
         **_interval(np.broadcast_to(np.asarray(sv, dtype=float), cl_s.shape))}
        for (n, u), m, ty, sv in zip(names, map_v, typ_v, samp_v, strict=True)
    ]

    # observations
    f_map = conc_2cmt(t_obs, doses, *post.map_params)
    f_prior = conc_2cmt(t_obs, doses, *post.typical)
    during = [bool(np.any((doses[:, 0] < t) & (t < doses[:, 0] + doses[:, 2]))) for t in t_obs]
    observations = [
        {"time_h": float(t), "concentration_mg_l": float(y), "predicted_map_mg_l": float(fm),
         "predicted_prior_mg_l": float(fp), "during_infusion": d}
        for t, y, fm, fp, d in zip(t_obs, y_obs, f_map, f_prior, during, strict=True)
    ]

    warnings = _build_warnings(model, pat, crcl, doses, levels, during, post.iwres, hours(pat["scr_measured_at"]))
    warnings += _safety_warnings(model, pat, doses, dose_idx, post)
    recs = [] if post.degenerate else optimize(post, crcl_model, dialysis, low, high, mic)
    if recs and max(r["pta"] for r in recs) < TARGET_UNREACHABLE_PTA:
        warnings.append(_warning(
            "target_unreachable", "warning",
            f"No candidate regimen reaches AUC24/MIC {low:g}-{high:g} with probability >= "
            f"{TARGET_UNREACHABLE_PTA:.0%} (best {max(r['pta'] for r in recs):.0%}); review MIC, target and "
            "inputs, and consider specialist input.", "options"))
    daily_dose = dose_mg * 24.0 / tau
    auc24_ss = _interval(daily_dose / cl_s)
    two_level = _two_level(doses, levels, (dose_mg, tau, tinf), auc24_ss["median"])
    diff = two_level["relative_difference"]
    if diff is not None and abs(diff) > AUC_METHOD_DISAGREEMENT:
        warnings.append(_warning(
            "auc_method_disagreement", "warning",
            f"Two-level log-linear AUC24 {two_level['auc24']:.0f} mg*h/L differs from the Bayesian AUC24 "
            f"{auc24_ss['median']:.0f} by {diff:+.0%} (limit {AUC_METHOD_DISAGREEMENT:.0%}); check level and "
            "dose times, infusion duration, units and steady state before relying on either.", "levels"))
    out = {
        "disclaimer": DISCLAIMER,
        "provenance": estimate_provenance(req, seed),
        "method": post.method,
        "model_id": model["id"],
        "crcl": {k: crcl[k] for k in
                 ("crcl_ml_min", "crcl_model_ml_min", "weight_basis", "weight_used_kg", "ibw_kg", "adjbw_kg")},
        "on_hemodialysis": dialysis,
        "parameters": parameters,
        "current_regimen": {
            "dose_mg": dose_mg,
            "interval_h": tau,
            "infusion_duration_h": tinf,
            "auc24_ss": auc24_ss,
            "auc24_last_24h": auc_last,
            "trough_ss_mg_l": float(trough),
            "peak_ss_mg_l": float(peak),
            **target_probabilities(ratio, low, high),
        },
        "curve": {
            "t0": (t0.replace(tzinfo=UTC) if first.tzinfo else t0).isoformat(),
            "time_h": grid.tolist(),
            "prior_median": prior_curve.tolist(),
            "posterior_median": med.tolist(),
            "posterior_p05": p05.tolist(),
            "posterior_p95": p95.tolist(),
            "last_observation_h": float(t_obs.max()) if has_levels else None,
        },
        "observations": observations,
        "target": {"auc_low": low, "auc_high": high, "mic_mg_l": mic},
        "target_band_mg_l": {"low": low * mic / 24.0, "high": high * mic / 24.0},
        "recommendations": recs,
        "loading_dose": loading_dose(float(pat["weight_kg"]), model),
        "two_level_auc": two_level,
        "warnings": warnings,
    }
    if req.get("forecast") is not None and not post.degenerate:
        out["forecast"] = _build_forecast(req["forecast"], t0, doses, post)
    if opts.get("include_v1_sensitivity"):
        variant = deepcopy(model)
        v1 = variant["theta"]["V1"]
        v1["value"] = v1["alternative_value"]
        alt = estimate(variant, covariates, doses, levels, n_samples, seed)
        out["v1_sensitivity"] = {
            "baseline_v1_l": model["theta"]["V1"]["value"],
            "alternative_v1_l": v1["value"],
            "baseline_auc24": auc24_ss["median"],
            "alternative_auc24": float(np.median(daily_dose / alt.samples[:, 0])),
        }
    _assert_finite(out)
    return out


def _two_level(doses: FloatArray, levels: FloatArray, current: tuple[float, float, float],
               bayes_auc24: float) -> dict[str, Any]:
    """Log-linear AUC24 for the response, compared only when the levels were drawn on the current regimen."""
    r = two_level_auc(doses, levels)
    if r["auc24"] is not None and not np.allclose(
            (r["dose_mg"], r["interval_h"], r["infusion_duration_h"]), current, rtol=1e-9):
        r = {k: None for k in r} | {
            "reason": f"levels were drawn on {r['dose_mg']:g} mg q{r['interval_h']:g}h, not the current regimen"}
    auc = r["auc24"]
    return {"auc24": auc, "kel_per_h": r["kel_per_h"], "cmax_mg_l": r["cmax_mg_l"], "cmin_mg_l": r["cmin_mg_l"],
            "relative_difference": None if auc is None else auc / bayes_auc24 - 1.0, "reason": r["reason"]}


def _build_warnings(
    model: dict[str, Any],
    pat: dict[str, Any],
    crcl: dict[str, Any],
    doses: FloatArray,
    levels: FloatArray,
    during: list[bool],
    iwres: FloatArray,
    t_scr: float,
) -> list[dict[str, Any]]:
    w = _population_warnings(model, pat, crcl["crcl_model_ml_min"])
    scr = float(pat["scr_mg_dl"])
    dialysis = bool(pat["on_hemodialysis"])
    t_last_dose = float(doses[:, 0].max())
    t_last_level = float(levels[:, 0].max()) if len(levels) else None
    t_latest = max(t_last_dose, t_last_level or -math.inf)

    for i, d in enumerate(during):
        if d:
            w.append(_warning("level_during_infusion", "warning",
                              f"Level {i + 1} (at {levels[i, 0]:.2f} h) was drawn during an infusion; "
                              "check the sample and infusion times.", f"levels.{i}.time"))
    if t_latest - t_scr > STALE_SCR_BEFORE_H:
        w.append(_warning("stale_scr", "warning",
                          f"SCr was measured {t_latest - t_scr:.1f} h before the latest dose or level "
                          f"(limit {STALE_SCR_BEFORE_H:g} h); renal function may have changed.",
                          "patient.scr_measured_at"))
    elif t_scr - t_latest > STALE_SCR_AFTER_H:
        w.append(_warning("stale_scr", "warning",
                          f"SCr was measured {t_scr - t_latest:.1f} h after the latest dose or level "
                          f"(limit {STALE_SCR_AFTER_H:g} h); it may not reflect renal function during dosing.",
                          "patient.scr_measured_at"))
    for i, r in enumerate(iwres):
        if abs(r) > POOR_FIT_IWRES:
            w.append(_warning("poor_fit", "warning",
                              f"Level {i + 1} fits poorly (IWRES {r:.2f}, |IWRES| > {POOR_FIT_IWRES:g}); "
                              "check sample time, dose record and units.", f"levels.{i}.concentration_mg_l"))
    if dialysis and scr < HD_LOW_SCR:
        w.append(_warning("dialysis_check", "warning",
                          f"On hemodialysis but SCr is {scr:g} mg/dL (< {HD_LOW_SCR:g}); confirm dialysis status.",
                          "patient.on_hemodialysis"))
    elif not dialysis and scr > NON_HD_HIGH_SCR:
        w.append(_warning("dialysis_check", "warning",
                          f"Not on hemodialysis but SCr is {scr:g} mg/dL (> {NON_HD_HIGH_SCR:g}); "
                          "confirm dialysis status.", "patient.on_hemodialysis"))
    if dialysis:
        w.append(_warning("dialysis_check", "info",
                          "Hemodialysis: DIAL=1 applied (CL x0.7, V1 x0.5). CrCl is computed from the entered SCr; "
                          "how the model's study handled CrCl in HD patients is unverified.",
                          "patient.on_hemodialysis"))
    if crcl["floor_applied"] or crcl["cap_applied"]:
        rules = []
        if crcl["floor_applied"]:
            rules.append(f"SCr {scr:g} raised to {crcl['scr_used_mg_dl']:g} mg/dL (age >= 65 floor)")
        if crcl["cap_applied"]:
            rules.append(f"capped at {model['covariate_model']['crcl_cap_ml_min']} mL/min")
        w.append(_warning("crcl_capped", "info",
                          f"Model CrCl {crcl['crcl_model_ml_min']:.1f} mL/min differs from Cockcroft-Gault "
                          f"{crcl['crcl_ml_min']:.1f} mL/min: {'; '.join(rules)}.", "patient.scr_mg_dl"))
    if t_last_level is not None and t_last_dose - t_last_level > EXTRAPOLATION_H:
        w.append(_warning("extrapolation", "warning",
                          f"Latest level is {t_last_dose - t_last_level:.1f} h older than the latest dose "
                          f"(> {EXTRAPOLATION_H:g} h); the posterior may not reflect current renal function.",
                          f"levels.{int(np.argmax(levels[:, 0]))}.time"))
    if t_last_level is None:
        w.append(_warning("prior_only", "info",
                          "No levels supplied: predictions use population priors only (method 'prior').",
                          "levels"))
    for i, y in enumerate(levels[:, 1]):
        if y < LLOQ_MG_L:
            w.append(_warning("low_concentration", "info",
                              f"Level {i + 1} is {y:g} mg/L, below a typical assay LLOQ ({LLOQ_MG_L:g} mg/L).",
                              f"levels.{i}.concentration_mg_l"))
    return w


def _assert_finite(obj: Any, path: str = "") -> None:
    """Raise on nan/inf anywhere in response; api turns it into a 500, never a silent null."""
    if isinstance(obj, float) and not math.isfinite(obj):
        raise ValueError(f"non-finite value in response at {path or 'root'}")
    if isinstance(obj, dict):
        for k, v in obj.items():
            _assert_finite(v, f"{path}.{k}" if path else k)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            _assert_finite(v, f"{path}.{i}")


def _safety_warnings(
    model: dict[str, Any], pat: dict[str, Any], doses: FloatArray, idx: npt.NDArray[np.int_], post: Any,
) -> list[dict[str, Any]]:
    """Input plausibility (units, typos), atypical estimates and numerical issues."""
    w = []
    bmi = float(pat["weight_kg"]) / (float(pat["height_cm"]) / 100.0) ** 2
    if not BMI_RANGE[0] <= bmi <= BMI_RANGE[1]:
        w.append(_warning("input_check", "warning",
                          f"BMI {bmi:.1f} kg/m2 is outside {BMI_RANGE[0]:g}-{BMI_RANGE[1]:g}; confirm weight is in kg "
                          "(not lb) and height in cm.", "patient.weight_kg"))
    skip = 1 if len(doses) > 2 else 0  # first dose may be a loading dose
    ref = float(np.median(doses[skip:, 1]))
    for i, d in enumerate(doses[:, 1]):
        if i >= skip and (d * DOSE_RATIO_CHECK < ref or d > ref * DOSE_RATIO_CHECK):
            w.append(_warning("input_check", "warning",
                              f"Dose {idx[i] + 1} ({d:g} mg) differs from the typical dose in this history "
                              f"({ref:g} mg) by more than {DOSE_RATIO_CHECK:g}x; check for a typo or decimal error.",
                              f"doses.{idx[i]}.dose_mg"))
    for i in range(1, len(doses)):
        gap = doses[i, 0] - doses[i - 1, 0]
        overlap = doses[i, 0] < doses[i - 1, 0] + doses[i - 1, 2]
        if gap < MIN_DOSE_GAP_H or overlap:
            w.append(_warning(
                "input_check", "critical" if overlap else "warning",
                f"Dose {idx[i] + 1} starts {gap:.2f} h after dose {idx[i - 1] + 1}"
                f"{' while it is still infusing' if overlap else ''}; "
                "check for a duplicate or mis-timed entry.", f"doses.{idx[i]}.start_time"))
    if post.method == "map":
        z = post.eta_map / np.sqrt(omega2(model))
        for name, zi in zip(("CL", "V1", "V2"), z, strict=True):
            if abs(zi) > ATYPICAL_ETA_SD:
                w.append(_warning("atypical_estimate", "warning",
                                  f"Individual {name} is {zi:+.1f} SD from the population value for these "
                                  f"covariates (limit {ATYPICAL_ETA_SD:g} SD); verify level units, sample "
                                  "and dose times, and dialysis status before relying on it.", "levels"))
    for msg in post.issues:
        w.append(_warning("numerical_issue", "warning", f"Estimation: {msg}; interpret uncertainty with caution.",
                          None))
    if post.degenerate:
        w.append(_warning("numerical_issue", "critical",
                          "Estimate is unreliable (fit at the search limit or posterior sampling collapsed); "
                          "regimen recommendations withheld. Check level units, sample and dose times.", "levels"))
    return w
