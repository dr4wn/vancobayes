"""Population model loading and covariate model (values only from model_goti2018.json)."""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path
from typing import Any

import numpy as np

from .pk import FloatArray, Params

MODEL_PATH = Path(__file__).with_name("model_goti2018.json")
IIV_PARAMS = ("CL", "V1", "V2")


@cache
def load_model() -> dict[str, Any]:
    """Parsed model JSON (cached; treat as read-only)."""
    data: dict[str, Any] = json.loads(MODEL_PATH.read_text(encoding="utf-8"))
    return data


def typical_params(model: dict[str, Any], crcl_model: float, weight_kg: float, dialysis: bool) -> Params:
    """Typical CL, V1, Q, V2 for covariates; CrCl capped again defensively."""
    th = {k: float(v["value"]) for k, v in model["theta"].items()}
    cm = model["covariate_model"]
    dial = 1.0 if dialysis else 0.0
    crcl = min(crcl_model, float(cm["crcl_cap_ml_min"]))
    cl = th["CL"] * (crcl / cm["crcl_reference_ml_min"]) ** th["CL_CRCL_EXP"] * th["CL_DIAL"] ** dial
    v1 = th["V1"] * (weight_kg / cm["weight_reference_kg"]) ** th["V1_WT_EXP"] * th["V1_DIAL"] ** dial
    return Params(cl, v1, th["Q"], th["V2"])


def omega2(model: dict[str, Any]) -> FloatArray:
    """Log-scale IIV variances for CL, V1, V2."""
    return np.array([model["omega"][p]["omega2_log"] for p in IIV_PARAMS], dtype=float)


def residual(model: dict[str, Any]) -> tuple[float, float]:
    """Residual error (proportional CV, additive SD mg/L)."""
    r = model["residual"]
    return float(r["proportional_cv"]), float(r["additive_sd_mg_l"])
