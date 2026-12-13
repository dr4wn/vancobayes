"""MAP Bayesian estimation; Laplace approximation refined by sampling-importance-resampling (SIR)."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any

import numpy as np
import numpy.typing as npt
from scipy.optimize import minimize

from .model import omega2, residual, typical_params
from .pk import FloatArray, Params, conc_2cmt

ETA_BOUND_SD = 5.0
HESS_STEP = 1e-3  # in eta / omega units
MIN_PRECISION = 0.25  # posterior sd never above 2 prior sd along any direction
STARTS = ((0.0, 0.0, 0.0), (1.0, -1.0, 1.0), (-1.0, 1.0, -1.0))
# hard eval caps bound worst-case cpu (REQ-049); validation max 112 / 232, so caps never bind there
LBFGS_MAXFUN = 300
NM_MAXFEV = 800
SIR_PROPOSAL_SCALE = 1.5  # laplace sd inflation for proposal tails
SIR_DRAWS_PER_SAMPLE = 4
SIR_MIN_ESS = 100.0


@dataclass(frozen=True)
class Posterior:
    method: str  # prior | map
    eta_map: FloatArray  # CL, V1, V2
    cov: FloatArray  # 3x3, eta scale
    samples: FloatArray  # (n, 4): CL, V1, Q, V2
    typical: Params
    map_params: Params
    iwres: FloatArray  # per observation at MAP
    ofv: float  # -2 log posterior at MAP (0 for prior)
    issues: tuple[str, ...] = ()  # numerical problems worth surfacing
    degenerate: bool = False  # estimate unreliable: search bound hit or sir collapsed


def individual(typical: Params, eta: npt.ArrayLike) -> Params:
    """Individual parameters from etas (last axis CL, V1, V2); Q has no IIV."""
    e = np.asarray(eta, dtype=float)
    cl, v1, q, v2 = typical
    return Params(cl * np.exp(e[..., 0]), v1 * np.exp(e[..., 1]), q, v2 * np.exp(e[..., 2]))


def neg2_log_posterior(
    eta: npt.ArrayLike,
    typical: Params,
    om2: FloatArray,
    doses: npt.ArrayLike,
    t: FloatArray,
    y: FloatArray,
    prop: float,
    add: float,
) -> float:
    """sum[(y-f)^2/var + ln var] + sum eta^2/omega2, var = (prop f)^2 + add^2."""
    e = np.asarray(eta, dtype=float)
    f = conc_2cmt(t, doses, *individual(typical, e))
    var = (prop * f) ** 2 + add**2
    return float(np.sum((y - f) ** 2 / var + np.log(var)) + np.sum(e**2 / om2))


def neg2_log_posterior_batch(
    z: FloatArray, typical: Params, sd: FloatArray, doses: npt.ArrayLike, t: FloatArray, y: FloatArray,
    prop: float, add: float,
) -> FloatArray:
    """Vectorized neg2_log_posterior over rows of z (eta / omega units)."""
    f = conc_2cmt(t, doses, *individual(typical, (z * sd)[:, None, :]))
    var = (prop * f) ** 2 + add**2
    out: FloatArray = np.sum((y - f) ** 2 / var + np.log(var), axis=1) + np.sum(z**2, axis=1)
    return out


def _sir(
    z_map: FloatArray, cov_z: FloatArray, n: int, rng: np.random.Generator,
    neg2: Callable[[FloatArray], FloatArray],
) -> tuple[FloatArray, float]:
    """Resample inflated-laplace proposal draws by posterior/proposal weights; returns (z, ess)."""
    prop_cov = cov_z * SIR_PROPOSAL_SCALE**2
    zp = rng.multivariate_normal(z_map, prop_cov, size=n * SIR_DRAWS_PER_SAMPLE)
    d = zp - z_map
    log_q = -0.5 * np.einsum("ij,jk,ik->i", d, np.linalg.inv(prop_cov), d)
    log_w = -0.5 * neg2(zp) - log_q
    log_w = np.where(np.isfinite(log_w), log_w, -np.inf)
    w = np.exp(log_w - log_w.max())
    w /= w.sum()
    ess = float(1.0 / np.sum(w**2))
    return zp[rng.choice(len(zp), size=n, replace=True, p=w)], ess


def _hessian(fun: Callable[[FloatArray], float], x: FloatArray, h: float) -> FloatArray:
    n = len(x)
    step = np.eye(n) * h
    f0 = fun(x)
    hess = np.empty((n, n))
    for i in range(n):
        hess[i, i] = (fun(x + step[i]) - 2 * f0 + fun(x - step[i])) / h**2
        for j in range(i + 1, n):
            pp, pm = fun(x + step[i] + step[j]), fun(x + step[i] - step[j])
            mp, mm = fun(x - step[i] + step[j]), fun(x - step[i] - step[j])
            hess[i, j] = hess[j, i] = (pp - pm - mp + mm) / (4 * h**2)
    return hess


def _laplace_cov(hess_neg2: FloatArray) -> tuple[FloatArray, bool]:
    """Covariance = inverse Hessian of -log posterior (= 0.5 * Hessian of -2LL); PD-floored.

    second value true when fallback or eigenvalue floor was needed
    """
    prec = 0.5 * (0.5 * (hess_neg2 + hess_neg2.T))
    if not np.all(np.isfinite(prec)):
        return np.eye(len(prec)), True
    w, vec = np.linalg.eigh(prec)
    floored = bool(np.any(w < MIN_PRECISION))
    w = np.maximum(w, MIN_PRECISION)
    cov: FloatArray = (vec / w) @ vec.T
    return cov, floored


def estimate(
    model: dict[str, Any],
    covariates: Mapping[str, Any],
    doses: npt.ArrayLike,
    levels: npt.ArrayLike = (),
    n_samples: int = 1000,
    seed: int = 20240101,
    residual_error: tuple[float, float] | None = None,
) -> Posterior:
    """Posterior for one patient.

    covariates: crcl_model, weight_kg, dialysis (typical_params keywords).
    levels: (n, 2) time h, concentration mg/L. residual_error overrides (prop, add).
    """
    typ = typical_params(model, **covariates)
    om2 = omega2(model)
    sd = np.sqrt(om2)
    prop, add = residual_error or residual(model)
    lv = np.asarray(levels, dtype=float).reshape(-1, 2)
    t, y = lv[:, 0], lv[:, 1]
    rng = np.random.default_rng(seed)

    issues: list[str] = []
    degenerate = False
    if len(lv) == 0:
        eta_map, cov_z, ofv = np.zeros(3), np.eye(3), 0.0
    else:
        # optimize in z = eta / omega: unit prior scale, symmetric bounds
        def obj(z: FloatArray) -> float:
            return neg2_log_posterior(z * sd, typ, om2, doses, t, y, prop, add)

        bounds = [(-ETA_BOUND_SD, ETA_BOUND_SD)] * 3
        fits = [minimize(obj, np.array(z0), method="L-BFGS-B", bounds=bounds,
                         options={"maxfun": LBFGS_MAXFUN}) for z0 in STARTS]
        best = min(fits, key=lambda r: r.fun)
        # polish: sharp objectives (tiny residual error) can stall L-BFGS-B short of the mode
        polished = minimize(obj, best.x, method="Nelder-Mead", bounds=bounds,
                            options={"xatol": 1e-10, "fatol": 1e-12, "maxiter": 4000,
                                     "maxfev": NM_MAXFEV})
        z_map = polished.x if polished.fun <= best.fun else best.x
        eta_map, ofv = z_map * sd, float(min(polished.fun, best.fun))
        cov_z, floored = _laplace_cov(_hessian(obj, z_map, HESS_STEP))
        if not (best.success or polished.success):
            issues.append("optimizer did not report convergence")
        if np.any(np.abs(z_map) >= ETA_BOUND_SD - 1e-3):
            degenerate = True
            issues.append(f"estimate reached the +/-{ETA_BOUND_SD:g} SD search bound")
        if floored:
            issues.append("posterior curvature was regularized (Hessian floor or fallback)")

    if len(lv) == 0:
        z = rng.multivariate_normal(np.zeros(3), cov_z, size=n_samples)
    else:
        z, ess = _sir(eta_map / sd, cov_z, n_samples, rng,
                      lambda zz: neg2_log_posterior_batch(zz, typ, sd, doses, t, y, prop, add))
        if ess < SIR_MIN_ESS:
            degenerate = True
            z = rng.multivariate_normal(eta_map / sd, cov_z, size=n_samples)
            issues.append(f"importance resampling degenerate (ESS {ess:.0f}); using Laplace samples")
    ind = individual(typ, z * sd)
    samples = np.column_stack([ind.CL, ind.V1, np.full(n_samples, typ.Q), ind.V2])
    map_params = individual(typ, eta_map)
    if len(lv):
        f = conc_2cmt(t, doses, *map_params)
        iwres = (y - f) / np.sqrt((prop * f) ** 2 + add**2)
    else:
        iwres = np.zeros(0)
    return Posterior(
        method="map" if len(lv) else "prior",
        eta_map=eta_map,
        cov=cov_z * np.outer(sd, sd),
        samples=samples,
        typical=typ,
        map_params=Params(*(float(v) for v in map_params)),
        iwres=iwres,
        ofv=ofv,
        issues=tuple(issues),
        degenerate=degenerate,
    )
