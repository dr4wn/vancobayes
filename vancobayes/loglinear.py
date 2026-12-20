"""Two-level log-linear (Sawchuk-Zaske) steady-state AUC24, a second opinion beside the Bayesian AUC.

Educational demo. Not for clinical use.

Equations: Pai MP, Russo A, Novelli A, Venditti M, Falcone M. Simplified equations using two concentrations to
calculate area under the curve for antimicrobials with concentration-dependent pharmacodynamics: daptomycin as a
motivating example. Antimicrob Agents Chemother. 2014;58(6):3162-3167. doi:10.1128/AAC.02355-14 (PMC4068499),
Methods, "Calculation of area under the curve", equations 1, 4 and 5 and the extrapolation text after them:

    kel   = ln(Cp / Ct) / t                                    (eq 1, t = time between the two levels)
    Cmax  = Cp * exp(kel * (t_p - t_inf))                      (peak back-extrapolated to the end of infusion)
    Cmin  = Ct * exp(-kel * (tau - t_t))                       (trough forward-extrapolated to the end of tau)
    AUCtau = t_inf * (Cmax + Cmin) / 2 + (Cmax - Cmin) / kel   (eq 5, multiple doses: trapezoid over the
                                                                infusion, t' = infusion time, plus the
                                                                log-linear area after it)

t_p, t_t are hours from the start of the sampled dose. Pai et al. used q24h daptomycin, so AUCtau was AUC24;
here AUC24 = AUCtau * 24 / tau, the steady-state daily AUC (not an equation from that paper). The vancomycin
application is Pai MP, Neely M, Rodvold KA, Lodise TP. Adv Drug Deliv Rev. 2014;77:50-57.
doi:10.1016/j.addr.2014.05.016, the reference Rybak 2020 cites for these equations; its full text could not be
retrieved (publisher returned 403), so its own equation and page numbers are UNVERIFIED. Both papers describe
the method as Begg et al.'s aminoglycoside approach modified by Pai and Rodvold.

Applicability (Rybak MJ et al. Am J Health-Syst Pharm. 2020;77(11):835-864. doi:10.1093/ajhp/zxaa036, section
Therapeutic Monitoring, "First-order PK analytic equations": two timed concentrations near steady state, a
postdistributional peak 1 to 2 h after the end of infusion, trough in the same dosing interval). Checked here,
each failure returns a reason instead of a number:
- two levels after the same dose, the earlier >= POST_DISTRIBUTION_H after the end of infusion
- both within one dosing interval (before the next dose, or within tau of the dose if none followed)
- the levels at least MIN_GAP_H apart, the earlier one higher
- a regular regimen (same dose, infusion and interval) given long enough before the sampled dose to be at
  STEADY_STATE_FRACTION of steady state, judged with the kel from the two levels
- infusion shorter than the interval
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np

from .pk import FloatArray

POST_DISTRIBUTION_H = 1.0  # rybak 2020: peak 1 to 2 h after end of infusion
MIN_GAP_H = 4.0  # design choice, D-063
STEADY_STATE_FRACTION = 0.9  # design choice, D-063: about 3.3 half-lives on the regimen
INTERVAL_TOL_H = 0.5  # design choice, D-063: same 0.5 h grid the service rounds tau to


def _result(reason: str | None = None, **values: float) -> dict[str, Any]:
    keys = ("auc24", "kel_per_h", "cmax_mg_l", "cmin_mg_l", "dose_mg", "interval_h", "infusion_duration_h")
    return {"reason": reason, **{k: None if values.get(k) is None else float(values[k]) for k in keys}}


def two_level_auc(doses: FloatArray, levels: FloatArray) -> dict[str, Any]:
    """Steady-state AUC24 (mg h/L) from two levels in one dosing interval, or a reason it does not apply.

    doses (n, 3): start h, mg, infusion h, sorted by start. levels (m, 2): time h, mg/L.
    With more than two levels, uses the latest dosing interval holding two or more, and in it the first level
    past distribution and the last level.
    Returns auc24, kel_per_h, cmax_mg_l, cmin_mg_l and the sampled regimen (dose_mg, interval_h,
    infusion_duration_h), all None with a reason string when the method does not apply.
    """
    doses = np.asarray(doses, dtype=float).reshape(-1, 3)
    levels = np.asarray(levels, dtype=float).reshape(-1, 2)
    if len(levels) < 2:
        return _result("needs a peak and a trough drawn in the same dosing interval")
    starts = doses[:, 0]
    # dose each level follows; a level charted at a dose start is that interval's trough, so it belongs to the
    # previous dose; levels before the first dose are rejected by the api
    k_of = np.searchsorted(starts, levels[:, 0], side="left") - 1
    # skipped: pairing a pre-dose trough with the next peak (valid at steady state by periodicity), add when
    # a pre-dose trough is the usual draw and rybak's same-interval wording is relaxed
    shared = [k for k in np.unique(k_of) if k >= 0 and np.sum(k_of == k) >= 2]
    if not shared:
        return _result("needs two levels drawn after the same dose; a trough before a dose and a peak after it "
                       "are in different intervals")
    k = int(max(shared))
    start, dose_mg, tinf = (float(v) for v in doses[k])
    if k == 0:
        return _result("not at steady state: the levels follow the first dose")
    tau = round((start - starts[k - 1]) * 2) / 2
    if tinf >= tau:
        return _result("infusion is not shorter than the dosing interval")
    lv = levels[k_of == k]
    lv = lv[np.argsort(lv[:, 0], kind="stable")]
    phase = lv[:, 0] - start
    post = phase >= tinf + POST_DISTRIBUTION_H
    if post.sum() < 2:
        return _result(f"needs two levels at least {POST_DISTRIBUTION_H:g} h after the end of infusion "
                       "(after distribution)")
    (tp, cp), (tt, ct) = (phase[post][0], lv[post][0, 1]), (phase[-1], lv[-1, 1])
    # within one interval: before the next dose by construction, else within tau of this dose
    if tt > tau + INTERVAL_TOL_H:
        return _result("the trough is more than one dosing interval after its dose")
    if tt - tp < MIN_GAP_H:
        return _result(f"the two levels are less than {MIN_GAP_H:g} h apart")
    if not cp > ct:
        return _result("the earlier level is not higher than the later one")
    kel = math.log(cp / ct) / (tt - tp)
    # regular run of identical doses ending at the sampled dose
    r0 = k
    while r0 > 0 and (np.allclose(doses[r0 - 1, 1:], doses[k, 1:], rtol=1e-9)
                      and abs(starts[r0] - starts[r0 - 1] - tau) <= INTERVAL_TOL_H):
        r0 -= 1
    n_doses = k - r0 + 1
    # shortcut: accumulation as for a one-compartment drug started from zero; earlier, different doses
    # (e.g. a loading dose) are not credited, so a loaded patient may be called not at steady state
    accumulated = -math.expm1(-kel * n_doses * tau)
    if accumulated < STEADY_STATE_FRACTION:
        return _result(f"not at steady state: {n_doses} dose{'s' if n_doses > 1 else ''} of {dose_mg:g} mg "
                       f"q{tau:g}h reach about {accumulated:.0%} of steady state with the measured half-life "
                       f"{math.log(2) / kel:.1f} h (needs {STEADY_STATE_FRACTION:.0%})")
    cmax = cp * math.exp(kel * (tp - tinf))
    cmin = ct * math.exp(-kel * (tau - tt))
    auc_tau = tinf * (cmax + cmin) / 2.0 + (cmax - cmin) / kel
    return _result(auc24=auc_tau * 24.0 / tau, kel_per_h=kel, cmax_mg_l=cmax, cmin_mg_l=cmin,
                   dose_mg=dose_mg, interval_h=tau, infusion_duration_h=tinf)
