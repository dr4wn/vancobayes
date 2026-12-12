"""Body weights (Devine IBW, adjusted) and Cockcroft-Gault creatinine clearance."""

from __future__ import annotations

from typing import Any, Literal

from .model import load_model

WeightBasis = Literal["actual", "ideal", "adjusted"]

# goti SCr floor from model json, boundary >= per D-018
_CM = load_model()["covariate_model"]
SCR_FLOOR_AGE_YEARS = float(_CM["scr_floor_age_years"])
SCR_FLOOR_MG_DL = float(_CM["scr_floor_mg_dl"])


def ibw_kg(sex: str, height_cm: float) -> float:
    """Devine ideal body weight, inches over 60 floored at 0."""
    over_in = max(0.0, height_cm / 2.54 - 60.0)
    return (50.0 if sex == "male" else 45.5) + 2.3 * over_in


def adjbw_kg(sex: str, height_cm: float, weight_kg: float) -> float:
    """Adjusted body weight IBW + 0.4 (TBW - IBW); TBW when TBW < IBW."""
    ibw = ibw_kg(sex, height_cm)
    return weight_kg if weight_kg < ibw else ibw + 0.4 * (weight_kg - ibw)


def _cg(age: float, sex: str, weight: float, scr: float) -> float:
    return (140.0 - age) * weight / (72.0 * scr) * (0.85 if sex == "female" else 1.0)


def cockcroft_gault(
    age: float,
    sex: str,
    weight_kg: float,
    height_cm: float,
    scr_mg_dl: float,
    weight_basis: WeightBasis = "actual",
    model: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Raw CG CrCl plus model-input CrCl (elderly SCr floor, then cap from model file)."""
    model = model or load_model()
    ibw = ibw_kg(sex, height_cm)
    adj = adjbw_kg(sex, height_cm, weight_kg)
    weight = {"actual": weight_kg, "ideal": min(ibw, weight_kg), "adjusted": adj}[weight_basis]  # ibw capped at tbw
    raw = _cg(age, sex, weight, scr_mg_dl)
    floor_applied = age >= SCR_FLOOR_AGE_YEARS and scr_mg_dl < SCR_FLOOR_MG_DL
    floored = _cg(age, sex, weight, SCR_FLOOR_MG_DL) if floor_applied else raw
    cap = float(model["covariate_model"]["crcl_cap_ml_min"])
    return {
        "crcl_ml_min": raw,
        "crcl_model_ml_min": min(floored, cap),
        "weight_basis": weight_basis,
        "weight_used_kg": weight,
        "ibw_kg": ibw,
        "adjbw_kg": adj,
        "scr_used_mg_dl": SCR_FLOOR_MG_DL if floor_applied else scr_mg_dl,
        "floor_applied": floor_applied,
        "cap_applied": floored > cap,
    }
