"""Disagreement between two-level log-linear and Bayesian AUC24 on correctly entered steady-state data (D-063).

Educational demo. Not for clinical use.

Virtual patients from validation/simulate.py (covariates, etas, residual error), each given 8 identical maintenance
doses with no load, a peak 1-2 h after the last infusion and a trough within 30 min before the next dose. Prints
percentiles of |log-linear / Bayesian - 1| and the false-alarm rate at candidate thresholds.
Run: python -m validation.two_level_threshold [n_patients]  (2000 takes about a minute)
"""

from __future__ import annotations

import sys
from dataclasses import replace

import numpy as np

from vancobayes.estimation import estimate
from vancobayes.loglinear import two_level_auc
from vancobayes.model import load_model
from vancobayes.service import AUC_METHOD_DISAGREEMENT, DEFAULT_SAMPLES, DEFAULT_SEED

from .simulate import observe, simulate_population

N_DOSES = 8
POP_SEED = 777
TIMING_SEED = 5


def main(n: int) -> None:
    model = load_model()
    rng = np.random.default_rng(TIMING_SEED)
    rows, reasons = [], {}
    for p in simulate_population(n, POP_SEED, model):
        doses = np.array([[p.tau * k, p.maint_dose, p.tinf] for k in range(N_DOSES)])
        last = doses[-1, 0]
        times = np.array([last + p.tinf + 1.0 + rng.random(), last + p.tau - 0.5 * rng.random()])
        p = replace(p, doses=doses)
        y = observe(p, times, model)
        if np.isnan(y).any():
            reasons["below LLOQ"] = reasons.get("below LLOQ", 0) + 1
            continue
        levels = np.column_stack([times, y])
        r = two_level_auc(doses, levels)
        if r["auc24"] is None:
            key = r["reason"].split(":")[0]
            reasons[key] = reasons.get(key, 0) + 1
            continue
        post = estimate(model, p.covariates, doses, levels, DEFAULT_SAMPLES, DEFAULT_SEED + p.pid)
        bayes = float(np.percentile(p.daily_dose / post.samples[:, 0], 50))
        rows.append((r["auc24"], bayes, p.auc24_true))
    ll, bayes, true = np.array(rows).T
    d = ll / bayes - 1
    print(f"patients {n}, method applied {len(d)}, not applied {reasons}")
    print(f"log-linear / Bayesian - 1: median {np.median(d):+.3f}, 2.5-97.5% {np.percentile(d, 2.5):+.3f} to "
          f"{np.percentile(d, 97.5):+.3f}")
    print("|difference| 50/90/95/99th percentiles:", np.round(np.percentile(np.abs(d), [50, 90, 95, 99]), 3))
    for thr in (0.2, 0.25, AUC_METHOD_DISAGREEMENT, 0.35, 0.4):
        print(f"threshold {thr:.2f}: false alarms {np.mean(np.abs(d) > thr):.1%}")
    for name, est in (("log-linear", ll), ("Bayesian", bayes)):
        e = est / true - 1
        print(f"{name} vs true AUC24: MPE {np.mean(e):+.1%}, RMSE {np.sqrt(np.mean(e**2)):.1%}")


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 2000)
