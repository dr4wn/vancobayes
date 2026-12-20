import math

import numpy as np
import pytest

from vancobayes.loglinear import MIN_GAP_H, POST_DISTRIBUTION_H, STEADY_STATE_FRACTION, two_level_auc
from vancobayes.model import load_model, typical_params
from vancobayes.pk import conc_1cmt, conc_2cmt


def regimen(n: int, mg: float = 1000.0, tau: float = 12.0, tinf: float = 1.0) -> np.ndarray:
    return np.array([[i * tau, mg, tinf] for i in range(n)])


def last(doses: np.ndarray) -> float:
    return float(doses[-1, 0])


# hand-computed values (pai et al. aac 2014 eq 1 and 5 with sawchuk-zaske extrapolation, x 24 / tau)
@pytest.mark.req("REQ-065")
def test_known_value_trough_at_end_of_interval() -> None:
    # q12h 1000 mg over 1 h; 20 mg/L at 2 h, 10 mg/L at 12 h after the 6th dose start
    # kel = ln(20/10) / 10 = 0.0693147; cmax = 20 * 2^(1/10) = 21.43547; cmin = 10 (drawn at tau)
    # auc_tau = 1 * (21.43547 + 10) / 2 + 11.43547 / 0.0693147 = 15.71773 + 164.97895 = 180.69668
    d = regimen(6)
    r = two_level_auc(d, [[last(d) + 2, 20.0], [last(d) + 12, 10.0]])
    assert r["reason"] is None
    assert r["kel_per_h"] == pytest.approx(0.0693147, rel=1e-6)
    assert r["cmax_mg_l"] == pytest.approx(21.43547, rel=1e-6)
    assert r["cmin_mg_l"] == pytest.approx(10.0, rel=1e-12)
    assert r["auc24"] == pytest.approx(361.39336, rel=1e-6)
    assert (r["dose_mg"], r["interval_h"], r["infusion_duration_h"]) == (1000, 12, 1)


@pytest.mark.req("REQ-065")
def test_known_value_both_levels_extrapolated() -> None:
    # q8h 1500 mg over 1.5 h; 36 mg/L at 3 h, 18 mg/L at 7.5 h: kel = ln 2 / 4.5 = 0.1540327
    # cmax = 36 * 2^(1.5/4.5) = 45.35716; cmin = 18 * 2^(-0.5/4.5) = 16.66574
    # auc_tau = 1.5 * 62.02290 / 2 + 28.69141 / 0.1540327 = 46.51718 + 186.26832 = 232.78549; x 3 = 698.35648
    d = regimen(8, mg=1500, tau=8, tinf=1.5)
    r = two_level_auc(d, [[last(d) + 3, 36.0], [last(d) + 7.5, 18.0]])
    assert r["kel_per_h"] == pytest.approx(0.1540327, rel=1e-6)
    assert r["cmax_mg_l"] == pytest.approx(45.35716, rel=1e-6)
    assert r["cmin_mg_l"] == pytest.approx(16.66574, rel=1e-6)
    assert r["auc24"] == pytest.approx(698.35648, rel=1e-6)


@pytest.mark.req("REQ-065")
def test_trough_charted_at_next_dose_start_belongs_to_previous_interval() -> None:
    d = regimen(6)
    r = two_level_auc(d, [[last(d) - 10, 20.0], [last(d), 10.0]])
    assert r["auc24"] == pytest.approx(361.39336, rel=1e-6)


@pytest.mark.req("REQ-065")
def test_uses_latest_interval_with_two_levels() -> None:
    # extra level in an earlier interval and a third level in the sampled one: first post-distribution and last
    d = regimen(6)
    t = last(d)
    r = two_level_auc(d, [[t - 10, 99.0], [t + 1.5, 50.0], [t + 2, 20.0], [t + 7, 14.0], [t + 12, 10.0]])
    assert r["auc24"] == pytest.approx(361.39336, rel=1e-6)


def assert_reason(doses: np.ndarray, levels: list[list[float]], text: str) -> None:
    r = two_level_auc(doses, levels)
    assert r["reason"] is not None and text in r["reason"], r["reason"]
    assert all(r[k] is None for k in r if k != "reason")


D6 = regimen(6)
T = last(D6)


@pytest.mark.req("REQ-065")
@pytest.mark.parametrize(("doses", "levels", "text"), [
    pytest.param(D6, [], "needs a peak and a trough", id="no_levels"),
    pytest.param(D6, [[T + 2, 20.0]], "needs a peak and a trough", id="one_level"),
    # trough before the dose, peak after it: different intervals
    pytest.param(D6, [[T - 0.5, 10.0], [T + 2, 20.0]], "after the same dose", id="different_intervals"),
    pytest.param(D6[:1], [[2, 20.0], [12, 10.0]], "follow the first dose", id="first_dose"),
    pytest.param(regimen(6, tau=12, tinf=12), [[T + 13, 20.0], [T + 18, 10.0]], "not shorter than",
                 id="infusion_not_shorter_than_interval"),
    pytest.param(D6, [[T + 0.5, 30.0], [T + 12, 10.0]], "after the end of infusion", id="during_infusion"),
    pytest.param(D6, [[T + 1.5, 30.0], [T + 12, 10.0]], "after the end of infusion", id="distribution_phase"),
    pytest.param(D6, [[T + 2, 20.0], [T + 13, 10.0]], "more than one dosing interval", id="beyond_interval"),
    pytest.param(D6, [[T + 2, 20.0], [T + 5, 15.0]], "less than 4 h apart", id="too_close"),
    pytest.param(D6, [[T + 2, 10.0], [T + 12, 10.0]], "not higher", id="peak_not_above_trough"),
    pytest.param(D6, [[T + 2, 10.0], [T + 12, 12.0]], "not higher", id="rising"),
    # half-life 69 h: 6 doses q12h reach about 45% of steady state
    pytest.param(D6, [[T + 2, 11.0], [T + 12, 10.0]], "not at steady state", id="not_steady_state"),
    # dose changed two doses ago: the 1000 mg run is two doses long
    pytest.param(np.r_[regimen(4, mg=500), regimen(2) + [48, 0, 0]], [[T + 2, 20.0], [T + 12, 10.0]],
                 "2 doses of 1000 mg", id="regimen_changed"),
    # irregular interval breaks the run
    pytest.param(np.r_[regimen(4), [[44, 1000, 1], [60, 1000, 1]]], [[T + 2, 20.0], [T + 12, 10.0]],
                 "not at steady state", id="irregular_interval"),
])
def test_inapplicable_returns_reason(doses: np.ndarray, levels: list[list[float]], text: str) -> None:
    assert_reason(doses, levels, text)


# exact boundaries of each applicability constant (d-044 convention)
@pytest.mark.req("REQ-065")
@pytest.mark.parametrize(("offset", "ok"), [(0.0, True), (-1e-9, False)])
def test_post_distribution_boundary(offset: float, ok: bool) -> None:
    t = T + 1.0 + POST_DISTRIBUTION_H + offset
    assert (two_level_auc(D6, [[t, 20.0], [T + 12, 10.0]])["auc24"] is not None) is ok


@pytest.mark.req("REQ-065")
@pytest.mark.parametrize(("offset", "ok"), [(0.0, True), (-1e-9, False)])
def test_min_gap_boundary(offset: float, ok: bool) -> None:
    levels = [[T + 8 - MIN_GAP_H - offset, 20.0], [T + 8, 10.0]]
    assert (two_level_auc(D6, levels)["auc24"] is not None) is ok


@pytest.mark.req("REQ-065")
@pytest.mark.parametrize(("scale", "ok"), [(1 + 1e-9, True), (1 - 1e-9, False)])
def test_steady_state_boundary(scale: float, ok: bool) -> None:
    # kel at which 6 doses q12h reach exactly the required fraction, nudged either side
    kel = -math.log(1 - STEADY_STATE_FRACTION) / (6 * 12) * scale
    levels = [[T + 2, 20.0], [T + 12, 20.0 * math.exp(-kel * 10)]]
    assert (two_level_auc(D6, levels)["auc24"] is not None) is ok


@pytest.mark.req("REQ-065")
def test_trough_at_interval_tolerance() -> None:
    # last dose, trough 0.5 h past tau still counts (same 0.5 h grid as the service's tau)
    assert two_level_auc(D6, [[T + 2, 20.0], [T + 12.5, 10.0]])["auc24"] is not None


# engine-simulated steady state: log-linear auc vs true daily dose / CL
COVARIATES = [(120, 70, 1000.0, 12.0, 1.0), (60, 80, 1250.0, 12.0, 1.5), (30, 70, 1000.0, 12.0, 1.0),
              (150, 100, 1500.0, 12.0, 1.5), (90, 90, 1000.0, 8.0, 1.0)]


@pytest.mark.req("REQ-065")
@pytest.mark.parametrize(("crcl", "wt", "mg", "tau", "tinf"), COVARIATES)
def test_one_compartment_steady_state_is_nearly_exact(crcl: float, wt: float, mg: float, tau: float,
                                                      tinf: float) -> None:
    # monoexponential decline: only the infusion trapezoid approximates
    p = typical_params(load_model(), crcl, wt, False)
    d = regimen(80, mg, tau, tinf)
    t = np.array([last(d) + tinf + 1.0, last(d) + tau - 1e-9])
    v = p.V1 + p.V2
    r = two_level_auc(d, np.c_[t, conc_1cmt(t, d, p.CL, v)])
    assert r["auc24"] == pytest.approx(mg * 24 / tau / p.CL, rel=0.005)


@pytest.mark.req("REQ-065")
@pytest.mark.parametrize(("crcl", "wt", "mg", "tau", "tinf"), COVARIATES)
@pytest.mark.parametrize("eta", [(0.0, 0.0, 0.0), (0.3, -0.4, 0.2), (-0.3, 0.4, -0.2)])
def test_two_compartment_steady_state_close_to_true(crcl: float, wt: float, mg: float, tau: float, tinf: float,
                                                    eta: tuple[float, float, float]) -> None:
    # goti model, 80 doses (steady state), peak 1 h after infusion, trough at the end of the interval;
    # monoexponential fit of a biexponential decline overestimates (measured +0.2% to +7.7% on these 15 cases;
    # about +10% at q24h with a 1.5 h infusion, not tested here)
    p = typical_params(load_model(), crcl, wt, False)
    cl, v1, v2 = p.CL * math.exp(eta[0]), p.V1 * math.exp(eta[1]), p.V2 * math.exp(eta[2])
    d = regimen(80, mg, tau, tinf)
    t = np.array([last(d) + tinf + 1.0, last(d) + tau - 1e-9])
    r = two_level_auc(d, np.c_[t, conc_2cmt(t, d, cl, v1, p.Q, v2)])
    assert 0 <= r["auc24"] / (mg * 24 / tau / cl) - 1 < 0.10
