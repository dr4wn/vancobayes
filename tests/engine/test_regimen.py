import numpy as np
import pytest

from vancobayes import regimen
from vancobayes.estimation import estimate
from vancobayes.model import load_model
from vancobayes.regimen import infusion_h, loading_dose, optimize

MODEL = load_model()
DOSES = np.array([[0.0, 1000.0, 1.0], [12.0, 1000.0, 1.0]])


@pytest.mark.req("REQ-074")
def test_target_boundaries_inclusive() -> None:
    ratios = np.array([399.99, 400.0, 600.0, 600.01, 800.0])
    assert regimen.target_probabilities(ratios, 400, 600) == {
        "p_below_target": 0.2, "pta": 0.4, "p_above_target": 0.4,
    }


@pytest.mark.req("REQ-074")
@pytest.mark.parametrize("mic", [0.25, 1.0, 2.0, 4.0])
def test_probability_breakdown_uses_same_draws(mic: float) -> None:
    post = posterior()
    for row in optimize(post, 80, False, 350, 550, mic):
        auc = row["daily_dose_mg"] / post.samples[:, 0]
        assert row["p_below_target"] == np.mean(auc < 350 * mic)
        assert row["p_above_target"] == np.mean(auc > 550 * mic)
        assert row["pta"] == np.mean((auc >= 350 * mic) & (auc <= 550 * mic))


def posterior(crcl: float = 80.0, dialysis: bool = False):
    return estimate(MODEL, {"crcl_model": crcl, "weight_kg": 75.0, "dialysis": dialysis}, DOSES, [],
                    n_samples=1000, seed=11)


def all_candidates(monkeypatch: pytest.MonkeyPatch, crcl: float = 80.0, dialysis: bool = False) -> list[dict]:
    monkeypatch.setattr(regimen, "MAX_RESULTS", 10_000)
    return optimize(posterior(crcl, dialysis), crcl, dialysis)


@pytest.mark.req("REQ-022", "REQ-023")
def test_grid_composition_and_exclusions(monkeypatch: pytest.MonkeyPatch) -> None:
    got = {(r["dose_mg"], r["interval_h"]) for r in all_candidates(monkeypatch)}
    expected = {(float(d), tau) for tau in (8, 12, 24) for d in range(250, 3001, 250) if d * 24 / tau <= 4500}
    assert got == expected
    assert (1500.0, 8) in got and (1750.0, 8) not in got  # 4500/day kept, 5250 dropped
    assert (2250.0, 12) in got and (2500.0, 12) not in got


@pytest.mark.req("REQ-023")
@pytest.mark.parametrize(("crcl", "dialysis", "q48"), [(80.0, True, True), (29.9, False, True), (30.0, False, False)])
def test_q48_gating(monkeypatch: pytest.MonkeyPatch, crcl: float, dialysis: bool, q48: bool) -> None:
    taus = {r["interval_h"] for r in all_candidates(monkeypatch, crcl, dialysis)}
    assert (48 in taus) == q48


@pytest.mark.req("REQ-022", "REQ-023")
def test_flags_and_reported_values(monkeypatch: pytest.MonkeyPatch) -> None:
    post = posterior()
    cl = post.samples[:, 0]
    for r in all_candidates(monkeypatch):
        assert ("high_daily_dose" in r["flags"]) == (r["daily_dose_mg"] > 4000)
        assert ("high_trough" in r["flags"]) == (r["trough_ss_mg_l"] > 20)
        assert r["daily_dose_mg"] == r["dose_mg"] * 24 / r["interval_h"]
        assert r["auc24"]["median"] == pytest.approx(np.median(r["daily_dose_mg"] / cl))
        assert r["auc24"]["p05"] < r["auc24"]["median"] < r["auc24"]["p95"]
        ratio = r["daily_dose_mg"] / cl
        assert r["pta"] == pytest.approx(np.mean((ratio >= 400) & (ratio <= 600)))
        assert r["peak_ss_mg_l"] > r["trough_ss_mg_l"] > 0
    flagged = {(r["dose_mg"], r["interval_h"]): r["flags"] for r in all_candidates(monkeypatch)}
    assert "high_daily_dose" in flagged[(1500.0, 8)]  # 4500/day
    assert "high_daily_dose" not in flagged[(2000.0, 12)]  # exactly 4000/day


def _key(r: dict) -> tuple:
    return (-round(r["pta"], 2), bool(r["flags"]), abs(r["auc24"]["median"] - 500), -r["interval_h"])


@pytest.mark.req("REQ-023")
@pytest.mark.parametrize(("crcl", "dialysis"), [(80.0, False), (20.0, False), (10.0, True), (150.0, False)])
def test_sort_order_and_limit(monkeypatch: pytest.MonkeyPatch, crcl: float, dialysis: bool) -> None:
    top = optimize(posterior(crcl, dialysis), crcl, dialysis)
    assert len(top) == 12
    keys = [_key(r) for r in top]
    assert keys == sorted(keys)
    # top 12 are the best 12 of the full grid
    full = all_candidates(monkeypatch, crcl, dialysis)
    assert [_key(r) for r in full[:12]] == keys


@pytest.mark.req("REQ-023")
def test_equal_daily_dose_prefers_unflagged_longer_interval(monkeypatch: pytest.MonkeyPatch) -> None:
    # 250 q8h, 375 q12 (n/a), 750 q24h: same 750 mg/day, same AUC and PTA; q24h must outrank q8h
    full = all_candidates(monkeypatch, 10.0, True)
    order = [(r["dose_mg"], r["interval_h"]) for r in full]
    assert order.index((750.0, 24)) < order.index((250.0, 8))
    assert order.index((1500.0, 48)) < order.index((750.0, 24))


@pytest.mark.req("REQ-024")
@pytest.mark.parametrize(("dose", "hours"), [(250, 1.0), (500, 1.0), (1000, 1.0), (1250, 1.5), (1500, 1.5),
                                             (1750, 2.0), (2000, 2.0), (2250, 2.5), (3000, 3.0)])
def test_infusion_duration(dose: int, hours: float) -> None:
    assert infusion_h(dose) == hours


@pytest.mark.req("REQ-024")
def test_recommendations_use_infusion_rule() -> None:
    for r in optimize(posterior(), 80.0, False):
        assert r["infusion_duration_h"] == infusion_h(r["dose_mg"])


@pytest.mark.req("REQ-025")
@pytest.mark.parametrize(("weight", "dose"), [(70, 1750), (73, 1750), (75, 2000), (85, 2250), (30, 750),
                                              (120, 3000), (130, 3000), (250, 3000)])
def test_loading_dose(weight: float, dose: float) -> None:
    # 75 kg: 1875 -> half up 2000; 85 kg: 2125 -> 2250; >120 kg capped 3000
    ld = loading_dose(weight)
    assert ld["dose_mg"] == dose
    assert ld["mg_per_kg"] == pytest.approx(round(dose / weight, 1))
    assert "Rybak" in ld["rationale"] and "2020" in ld["rationale"]
    assert "20-35 mg/kg" in ld["rationale"] and "3000" in ld["rationale"]
