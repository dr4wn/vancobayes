"""Maintenance regimen grid search over posterior samples and loading dose."""

from __future__ import annotations

import math
from typing import Any

import numpy as np

from .estimation import Posterior
from .model import load_model
from .pk import FloatArray, Params, ss_conc_2cmt

# practicality limits (D-009..D-011)
DOSES_MG = range(250, 3001, 250)
INTERVALS_H = (8, 12, 24, 48)
MAX_DAILY_MG = 4500.0
FLAG_DAILY_MG = 4000.0
FLAG_TROUGH_MG_L = 20.0
Q48_MAX_CRCL = 30.0
MAX_RESULTS = 12
LOADING_MG_PER_KG = 25.0  # D-020, inside guideline range from model file


def infusion_h(dose_mg: float) -> float:
    """1 h per 1000 mg, minimum 1 h, rounded up to 0.5 h."""
    return max(1.0, math.ceil(dose_mg / 500.0) * 0.5)


def _interval(x: np.ndarray) -> dict[str, float]:
    med, p05, p95 = np.percentile(x, [50, 5, 95])
    return {"median": float(med), "p05": float(p05), "p95": float(p95)}


def target_probabilities(ratio: FloatArray, low: float, high: float) -> dict[str, float]:
    """Fractions of steady-state AUC24/MIC draws, with both limits inside target."""
    return {
        "p_below_target": float(np.mean(ratio < low)),
        "pta": float(np.mean((ratio >= low) & (ratio <= high))),
        "p_above_target": float(np.mean(ratio > high)),
    }


def optimize(
    posterior: Posterior,
    crcl_model: float,
    dialysis: bool,
    target_low: float = 400.0,
    target_high: float = 600.0,
    mic: float = 1.0,
) -> list[dict[str, Any]]:
    """Top regimens (D-028): PTA (2 dp) desc, unflagged first, |median AUC24/MIC - midpoint| asc, longer tau."""
    s = posterior.samples
    cl = s[:, 0]
    p = Params(*(s[:, i : i + 1] for i in range(4)))
    mid = (target_low + target_high) / 2
    ranked = []
    for tau in INTERVALS_H:
        if tau == 48 and not (dialysis or crcl_model < Q48_MAX_CRCL):
            continue
        for dose in DOSES_MG:
            daily = dose * 24.0 / tau
            if daily > MAX_DAILY_MG:
                continue
            tinf = infusion_h(dose)
            ratio = daily / cl / mic
            probabilities = target_probabilities(ratio, target_low, target_high)
            peak, trough = np.median(ss_conc_2cmt(np.array([tinf, tau]), dose, tau, tinf, p), axis=0)
            flags = []
            if daily > FLAG_DAILY_MG:
                flags.append("high_daily_dose")
            if trough > FLAG_TROUGH_MG_L:
                flags.append("high_trough")
            rec = {
                "dose_mg": float(dose),
                "interval_h": tau,
                "infusion_duration_h": tinf,
                "daily_dose_mg": daily,
                "auc24": _interval(daily / cl),
                "peak_ss_mg_l": float(peak),
                "trough_ss_mg_l": float(trough),
                **probabilities,
                "flags": flags,
            }
            rank = (-round(probabilities["pta"], 2), bool(flags), abs(float(np.median(ratio)) - mid), -tau)
            ranked.append((rank, rec))
    ranked.sort(key=lambda kr: kr[0])
    return [rec for _, rec in ranked[:MAX_RESULTS]]


def loading_dose(weight_kg: float, model: dict[str, Any] | None = None) -> dict[str, Any]:
    """25 mg/kg actual body weight, nearest 250 mg (half up), capped per guideline."""
    g = (model or load_model())["targets"]["loading_dose_mg_per_kg"]
    raw = LOADING_MG_PER_KG * weight_kg
    rounded = math.floor(raw / 250.0 + 0.5) * 250.0
    dose = min(rounded, float(g["max_mg"]))
    capped = " and capped" if dose < rounded else ""
    rationale = (
        f"{LOADING_MG_PER_KG:g} mg/kg x {weight_kg:g} kg actual body weight = {raw:.0f} mg, rounded to the "
        f"nearest 250 mg{capped} -> {dose:.0f} mg. Rybak et al. 2020 ASHP/IDSA/PIDS/SIDP consensus guideline: "
        f"a loading dose of {g['min']}-{g['max']} mg/kg actual body weight (max {g['max_mg']} mg) may be "
        "considered in critically ill patients with suspected or documented serious MRSA infection."
    )
    return {"dose_mg": dose, "mg_per_kg": round(dose / weight_kg, 1), "rationale": rationale}
