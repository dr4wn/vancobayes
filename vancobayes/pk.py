"""Analytic zero-order infusion solutions by superposition (1- and 2-compartment, steady state).

Doses are array-like of shape (n, 3): start time h, amount mg, duration h. Parameters may be
scalars or arrays broadcastable against t (e.g. shape (n_samples, 1) with t of shape (n_t,)).
"""

from __future__ import annotations

import math
from typing import NamedTuple

import numpy as np
import numpy.typing as npt

FloatArray = npt.NDArray[np.float64]
Num = float | FloatArray


class Params(NamedTuple):
    CL: Num
    V1: Num
    Q: Num
    V2: Num


def _kernel(s: Num, dur: float, lam: Num) -> FloatArray:
    """Response to unit-rate infusion of length dur, s h after its start, for exp(-lam t) disposition."""
    s = np.maximum(s, 0.0)
    out: FloatArray = np.exp(-lam * np.maximum(s - dur, 0.0)) * -np.expm1(-lam * np.minimum(s, dur)) / lam
    return out


def _doses(doses: npt.ArrayLike) -> FloatArray:
    return np.asarray(doses, dtype=float).reshape(-1, 3)


def macro_constants(cl: Num, v1: Num, q: Num, v2: Num) -> tuple[Num, Num, Num, Num]:
    """alpha, beta and unit-bolus coefficients (times V1) a_alpha, a_beta."""
    k10, k12, k21 = cl / v1, q / v1, q / v2
    # discriminant as sum of squares: strictly positive for Q > 0, so alpha > beta and no singularity
    root = np.sqrt((k10 + k12 - k21) ** 2 + 4.0 * k12 * k21)
    alpha = 0.5 * (k10 + k12 + k21 + root)
    beta = k10 * k21 / alpha  # product of roots, avoids cancellation
    a_alpha = (alpha - k21) / root
    return alpha, beta, a_alpha, 1.0 - a_alpha


def conc_1cmt(t: npt.ArrayLike, doses: npt.ArrayLike, cl: Num, v: Num) -> FloatArray:
    """One-compartment central concentration (mg/L)."""
    t = np.asarray(t, dtype=float)
    k = cl / v
    total = np.zeros(np.broadcast(t, k).shape)
    for start, amt, dur in _doses(doses):
        total += amt / dur * _kernel(t - start, dur, k)
    return total / v


def conc_2cmt(t: npt.ArrayLike, doses: npt.ArrayLike, cl: Num, v1: Num, q: Num, v2: Num) -> FloatArray:
    """Two-compartment central concentration (mg/L)."""
    t = np.asarray(t, dtype=float)
    alpha, beta, aa, ab = macro_constants(cl, v1, q, v2)
    total = np.zeros(np.broadcast(t, alpha, v1).shape)
    for start, amt, dur in _doses(doses):
        s = t - start
        total += amt / dur * (aa * _kernel(s, dur, alpha) + ab * _kernel(s, dur, beta))
    return total / v1


def conc_2cmt_grid(t: npt.ArrayLike, doses: npt.ArrayLike, cl: Num, v1: Num, q: Num, v2: Num) -> FloatArray:
    """conc_2cmt for 1-d t, cost n_t + n_doses instead of n_t x n_doses; same result up to rounding.

    Steps both exponential modes exactly between knots (t plus dose starts and ends), where the
    infusion rate is constant. Params scalar or (n, 1) as in conc_2cmt.
    """
    t = np.asarray(t, dtype=float)
    d = _doses(doses)
    ends = d[:, 0] + d[:, 2]
    knots = np.unique(np.concatenate([t, d[:, 0], ends]))
    # total infusion rate on each [knots[i], knots[i + 1])
    rate = ((d[:, 0] <= knots[:-1, None]) & (knots[:-1, None] < ends)) @ (d[:, 1] / d[:, 2])
    h = np.diff(knots)
    alpha, beta, aa, ab = macro_constants(cl, v1, q, v2)
    modes = []
    for lam, a in ((alpha, aa), (beta, ab)):
        # knots on leading axis: each step reads contiguous rows
        decay = np.moveaxis(np.exp(-lam * h), -1, 0).copy()
        gain = np.moveaxis(a * rate * -np.expm1(-lam * h) / lam, -1, 0).copy()
        x = np.zeros((len(knots), *decay.shape[1:]))
        for i in range(len(h)):
            x[i + 1] = x[i] * decay[i] + gain[i]
        modes.append(x)
    out: FloatArray = np.moveaxis(modes[0] + modes[1], 0, -1)[..., np.searchsorted(knots, t)] / v1
    return out


def ss_conc_2cmt(t_in_tau: npt.ArrayLike, dose: float, tau: float, tinf: float, params: Params) -> FloatArray:
    """Steady-state concentration at t_in_tau in [0, tau] h after a dose start (tinf may exceed tau)."""
    t = np.asarray(t_in_tau, dtype=float)
    alpha, beta, aa, ab = macro_constants(*params)
    n_run = math.ceil(tinf / tau)  # previous doses whose infusion can still be running
    total = np.zeros(np.broadcast(t, alpha, params.V1).shape)
    for lam, a in ((alpha, aa), (beta, ab)):
        part = sum(_kernel(t + n * tau, tinf, lam) for n in range(n_run))
        # older doses all post-infusion: geometric series 1 / (1 - exp(-lam tau))
        tail = np.exp(-lam * (t + n_run * tau - tinf)) * -np.expm1(-lam * tinf) / lam / -np.expm1(-lam * tau)
        total += a * (part + tail)
    return dose / tinf * total / params.V1


def auc24_ss(dose: Num, tau: float, cl: Num) -> Num:
    """Steady-state AUC over 24 h (mg h/L)."""
    return dose * 24.0 / tau / cl
