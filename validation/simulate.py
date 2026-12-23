"""Virtual patient generator for the VancoBayes simulation-estimation study.

Educational demo. Not for clinical use.

Covariates loosely resemble the Goti 2018 studied population; individual parameters and residual
error come from vancobayes/model_goti2018.json. Correctly specified scenarios use the same model for
simulation and estimation; run_study supplies a V1 variant for its paired misspecification arm.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import numpy as np

from vancobayes.crcl import cockcroft_gault
from vancobayes.estimation import individual
from vancobayes.model import load_model, omega2, residual, typical_params
from vancobayes.pk import FloatArray, Params, conc_2cmt

LLOQ_MG_L = 1.0  # observations below are dropped (not imputed)
LOADING_MG_PER_KG = 25.0
MAINT_MG_PER_KG = 15.0
MAX_SINGLE_MG = 3000.0
MAX_DAILY_MG = 4500.0
N_MAINT = 4  # trough drawn before 4th maintenance dose
PCT_MALE = 0.535
PCT_HD = 0.185


def _truncated(rng: np.random.Generator, draw: Any, n: int, lo: float, hi: float) -> FloatArray:
    """Rejection-sample n values of draw(size) inside [lo, hi]."""
    out = np.empty(0)
    while len(out) < n:
        x = draw(2 * n)
        out = np.concatenate([out, x[(x >= lo) & (x <= hi)]])
    return out[:n]


def round250(x: float) -> float:
    return max(250.0, 250.0 * round(x / 250.0))


def infusion_h(dose_mg: float) -> float:
    """1 h per g, min 1 h, up to next 0.5 h (D-010)."""
    return max(1.0, math.ceil(dose_mg / 1000.0 * 2.0) / 2.0)


def nomogram(weight_kg: float, crcl_ml_min: float, dialysis: bool) -> tuple[float, float, float]:
    """Empiric loading dose, maintenance dose, interval h."""
    loading = min(round250(LOADING_MG_PER_KG * weight_kg), MAX_SINGLE_MG)
    if dialysis or crcl_ml_min < 30:
        tau = 48.0
    elif crcl_ml_min < 60:
        tau = 24.0
    elif crcl_ml_min < 100:
        tau = 12.0
    else:
        tau = 8.0
    dose = min(round250(MAINT_MG_PER_KG * weight_kg), MAX_SINGLE_MG, 250.0 * math.floor(MAX_DAILY_MG * tau / 24.0 / 250.0))
    return loading, dose, tau


@dataclass(frozen=True)
class VirtualPatient:
    pid: int
    age: float
    sex: str
    weight_kg: float
    height_cm: float
    scr_mg_dl: float
    dialysis: bool
    crcl_model: float
    typical: Params
    eta: FloatArray  # CL, V1, V2
    true: Params
    doses: FloatArray  # (n, 3) start h, mg, duration h
    maint_dose: float
    tau: float
    tinf: float
    t_peak: float  # actual draw times, h from loading dose
    t_trough: float
    z: FloatArray  # standard normal residual draws (2 samples x [prop, add])

    @property
    def covariates(self) -> dict[str, Any]:
        return {"crcl_model": self.crcl_model, "weight_kg": self.weight_kg, "dialysis": self.dialysis}

    @property
    def daily_dose(self) -> float:
        return self.maint_dose * 24.0 / self.tau

    @property
    def auc24_true(self) -> float:
        return self.daily_dose / float(self.true.CL)


def add_residual_error(conc: FloatArray, z: FloatArray, model: dict[str, Any]) -> FloatArray:
    """Y = f (1 + eps_prop) + eps_add from standard normal z[..., 0], z[..., 1]."""
    prop, add = residual(model)
    out: FloatArray = conc * (1.0 + prop * z[..., 0]) + add * z[..., 1]
    return out


def observe(p: VirtualPatient, times: FloatArray, model: dict[str, Any] | None = None) -> FloatArray:
    """Noisy concentrations at actual draw times (one z row per time), NaN below LLOQ."""
    model = model or load_model()
    f = conc_2cmt(times, p.doses, *p.true)
    y = add_residual_error(f, p.z[: len(times)], model)
    return np.where(y < LLOQ_MG_L, np.nan, y)


def simulate_population(n: int, seed: int, model: dict[str, Any] | None = None) -> list[VirtualPatient]:
    """n virtual patients, fully determined by seed."""
    model = model or load_model()
    rng = np.random.default_rng(seed)
    male = rng.random(n) < PCT_MALE
    hd = rng.random(n) < PCT_HD
    age = _truncated(rng, lambda k: rng.normal(57.0, 18.0, k), n, 18.0, 101.0)
    height = np.where(
        male,
        _truncated(rng, lambda k: rng.normal(176.0, 7.5, k), n, 145.0, 210.0),
        _truncated(rng, lambda k: rng.normal(162.0, 7.0, k), n, 135.0, 195.0),
    )
    weight = np.where(
        male,
        _truncated(rng, lambda k: rng.lognormal(math.log(84.0), 0.27, k), n, 33.0, 255.0),
        _truncated(rng, lambda k: rng.lognormal(math.log(73.0), 0.30, k), n, 33.0, 255.0),
    )
    scr = np.where(
        hd,
        rng.uniform(5.0, 12.0, n),
        _truncated(rng, lambda k: rng.lognormal(0.0, 0.45, k), n, 0.4, 6.0),
    )
    eta = rng.normal(0.0, np.sqrt(omega2(model)), (n, 3))
    jitter = rng.random((n, 2))
    z = rng.standard_normal((n, 2, 2))

    pats = []
    for i in range(n):
        sex = "male" if male[i] else "female"
        crcl = cockcroft_gault(age[i], sex, weight[i], height[i], scr[i], model=model)["crcl_model_ml_min"]
        typ = typical_params(model, crcl, float(weight[i]), bool(hd[i]))
        loading, dose, tau = nomogram(float(weight[i]), crcl, bool(hd[i]))
        tinf = infusion_h(dose)
        doses = np.array([[0.0, loading, infusion_h(loading)]]
                         + [[tau * k, dose, tinf] for k in range(1, N_MAINT + 1)])
        pats.append(VirtualPatient(
            pid=i, age=float(age[i]), sex=sex, weight_kg=float(weight[i]), height_cm=float(height[i]),
            scr_mg_dl=float(scr[i]), dialysis=bool(hd[i]), crcl_model=float(crcl), typical=typ,
            eta=eta[i], true=Params(*(float(v) for v in individual(typ, eta[i]))), doses=doses,
            maint_dose=dose, tau=tau, tinf=tinf,
            t_peak=(N_MAINT - 1) * tau + tinf + 1.0 + jitter[i, 0],
            t_trough=N_MAINT * tau - jitter[i, 1],
            z=z[i],
        ))
    return pats
