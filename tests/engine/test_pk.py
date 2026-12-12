import math
from itertools import pairwise

import numpy as np
import pytest
from scipy.integrate import quad, solve_ivp

from vancobayes.pk import Params, auc24_ss, conc_1cmt, conc_2cmt, macro_constants, ss_conc_2cmt

N_REGIMENS = 60


def random_regimen(rng: np.random.Generator) -> np.ndarray:
    n = int(rng.integers(1, 7))
    # small gaps vs durations force overlapping infusions in many regimens
    starts = np.cumsum(np.r_[0.0, rng.uniform(0.3, 30.0, n - 1)])
    return np.column_stack([starts, rng.uniform(250, 3000, n), rng.uniform(0.25, 8.0, n)])


def random_params(rng: np.random.Generator) -> Params:
    return Params(rng.uniform(0.3, 10), rng.uniform(15, 150), rng.uniform(2, 15), rng.uniform(15, 120))


def ode_conc(doses: np.ndarray, t_eval: np.ndarray, cl: float, v1: float, q: float, v2: float) -> np.ndarray:
    """Independent ODE solution, integrated piecewise between infusion boundaries."""
    k10, k12, k21 = cl / v1, q / v1, q / v2
    edges = np.unique(np.r_[0.0, doses[:, 0], doses[:, 0] + doses[:, 2], t_eval.max()])
    y = np.zeros(2)
    out = np.full(len(t_eval), np.nan)
    for a, b in pairwise(edges):
        mid = 0.5 * (a + b)
        on = (doses[:, 0] <= mid) & (mid < doses[:, 0] + doses[:, 2])
        rate = float(np.sum(doses[on, 1] / doses[on, 2]))

        def rhs(_t: float, a_: np.ndarray, rate: float = rate) -> list[float]:
            return [rate - (k10 + k12) * a_[0] + k21 * a_[1], k12 * a_[0] - k21 * a_[1]]

        mask = (t_eval >= a) & (t_eval < b)
        sol = solve_ivp(rhs, (a, b), y, method="LSODA", rtol=1e-10, atol=1e-12,
                        t_eval=np.r_[t_eval[mask], b], max_step=0.25)
        out[mask] = sol.y[0, :-1] / v1
        y = sol.y[:, -1]
    out[t_eval == edges[-1]] = y[0] / v1
    return out


def eval_times(rng: np.random.Generator, doses: np.ndarray) -> np.ndarray:
    t_last = float((doses[:, 0] + doses[:, 2]).max())
    inside = doses[:, 0] + rng.uniform(0, 1, len(doses)) * doses[:, 2]  # points during infusions
    return np.unique(np.r_[np.linspace(0, t_last + 48, 80), inside])


def max_rel_err(analytic: np.ndarray, ode: np.ndarray) -> float:
    m = ode > 0.01
    return float(np.max(np.abs(analytic[m] - ode[m]) / ode[m]))


@pytest.mark.req("REQ-013")
def test_1cmt_matches_ode_randomized() -> None:
    rng = np.random.default_rng(1)
    worst = 0.0
    for _ in range(N_REGIMENS):
        doses, p = random_regimen(rng), random_params(rng)
        t = eval_times(rng, doses)
        # Q = 0 decouples peripheral compartment: plain 1-cmt ODE
        ode = ode_conc(doses, t, p.CL, p.V1, 0.0, 1.0)
        worst = max(worst, max_rel_err(conc_1cmt(t, doses, p.CL, p.V1), ode))
    print(f"1-cmt max rel err {worst:.2e}")
    assert worst < 1e-3


@pytest.mark.req("REQ-014")
def test_2cmt_matches_ode_randomized() -> None:
    rng = np.random.default_rng(2)
    worst = 0.0
    for _ in range(N_REGIMENS):
        doses, p = random_regimen(rng), random_params(rng)
        t = eval_times(rng, doses)
        worst = max(worst, max_rel_err(conc_2cmt(t, doses, *p), ode_conc(doses, t, *p)))
    print(f"2-cmt max rel err {worst:.2e}")
    assert worst < 1e-3


@pytest.mark.req("REQ-014")
def test_2cmt_broadcasts_over_samples() -> None:
    rng = np.random.default_rng(3)
    doses = random_regimen(rng)
    ps = [random_params(rng) for _ in range(5)]
    stacked = Params(*(np.array([p[i] for p in ps])[:, None] for i in range(4)))
    t = np.linspace(0, 60, 50)
    out = conc_2cmt(t, doses, *stacked)
    assert out.shape == (5, 50)
    for k, p in enumerate(ps):
        np.testing.assert_allclose(out[k], conc_2cmt(t, doses, *p), rtol=1e-14)


@pytest.mark.req("REQ-014")
def test_macro_constants_match_spec_worked_values() -> None:
    # docs/pk_model_spec.md section 2: CL 4.5, V1 58.4, Q 6.5, V2 38.4
    alpha, beta, _, _ = macro_constants(4.5, 58.4, 6.5, 38.4)
    assert alpha == pytest.approx(0.31640, abs=1e-5)
    assert beta == pytest.approx(0.04122, abs=1e-5)


@pytest.mark.req("REQ-015")
@pytest.mark.parametrize(
    ("p", "dose", "tau", "tinf"),
    [
        (Params(4.5, 58.4, 6.5, 38.4), 1000, 12, 1.0),
        (Params(1.2, 40.0, 6.5, 38.4), 1500, 24, 1.5),
        (Params(0.43, 33.4, 6.5, 38.4), 1000, 48, 1.0),  # HD-like, long half-life
        (Params(7.0, 90.0, 6.5, 38.4), 1500, 8, 1.5),
        (Params(3.0, 50.0, 6.5, 38.4), 1000, 8, 10.0),  # infusion longer than interval
    ],
)
def test_steady_state_matches_long_simulation(p: Params, dose: float, tau: float, tinf: float) -> None:
    _, beta, _, _ = macro_constants(*p)
    n = max(40, math.ceil(20 * math.log(2) / beta / tau))  # >= 20 half-lives
    doses = np.column_stack([np.arange(n) * tau, np.full(n, dose), np.full(n, tinf)])
    t = np.linspace(0, tau, 97)
    sim = conc_2cmt((n - 1) * tau + t, doses, *p)
    np.testing.assert_allclose(ss_conc_2cmt(t, dose, tau, tinf, p), sim, rtol=1e-3)


@pytest.mark.req("REQ-015")
@pytest.mark.parametrize(("dose", "tau", "tinf"), [(1000, 12, 1.0), (2000, 24, 2.0), (750, 8, 1.0), (1000, 48, 1)])
def test_auc24_ss_equals_integral_and_dose_over_cl(dose: float, tau: float, tinf: float) -> None:
    p = Params(2.7, 61.0, 6.5, 38.4)
    auc_tau, _ = quad(lambda x: float(ss_conc_2cmt(x, dose, tau, tinf, p)), 0, tau, points=[tinf],
                      epsabs=1e-10, epsrel=1e-12)
    auc24_num = auc_tau * 24 / tau
    assert auc24_ss(dose, tau, p.CL) == pytest.approx(dose * 24 / tau / p.CL, rel=1e-15)
    assert auc24_num == pytest.approx(auc24_ss(dose, tau, p.CL), rel=1e-3)
