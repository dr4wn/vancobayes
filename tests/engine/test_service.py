import json
import math
import time
from copy import deepcopy
from datetime import UTC
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import yaml
from jsonschema import Draft202012Validator

from vancobayes import service
from vancobayes.service import DISCLAIMER, run_estimate

from .conftest import T0, at

SPEC = yaml.safe_load((Path(__file__).parents[2] / "api" / "openapi.yaml").read_text())
VALIDATOR = Draft202012Validator({"$ref": "#/components/schemas/EstimateResponse", "components": SPEC["components"]})
REQUIRED = SPEC["components"]["schemas"]["EstimateResponse"]["required"]


def codes(resp: dict[str, Any]) -> list[str]:
    return [w["code"] for w in resp["warnings"]]


def find(resp: dict[str, Any], code: str) -> list[dict[str, Any]]:
    return [w for w in resp["warnings"] if w["code"] == code]


def assert_valid(resp: dict[str, Any]) -> None:
    VALIDATOR.validate(resp)
    json.dumps(resp, allow_nan=False)


@pytest.mark.req("REQ-021", "REQ-026", "REQ-001", "REQ-069")
def test_response_validates_against_openapi(base_request: dict) -> None:
    resp = run_estimate(base_request)
    assert_valid(resp)
    assert set(REQUIRED) <= set(resp)
    assert resp["disclaimer"] == DISCLAIMER == "Educational demo. Not for clinical use."
    assert resp["method"] == "map" and resp["model_id"] == "goti2018"
    provenance = resp["provenance"]
    assert provenance["app_version"] == "0.1.0"
    assert provenance["seed"] == 20240101
    assert len(provenance["model_sha256"]) == len(provenance["request_sha256"]) == 64
    assert [p["name"] for p in resp["parameters"]] == ["CL", "V1", "Q", "V2", "Vss", "half_life"]
    assert codes(resp) == []  # clean baseline


@pytest.mark.req("REQ-021")
def test_current_regimen_and_parameters(base_request: dict) -> None:
    resp = run_estimate(base_request)
    cr = resp["current_regimen"]
    assert (cr["dose_mg"], cr["interval_h"], cr["infusion_duration_h"]) == (1250, 12, 1.5)
    a = cr["auc24_ss"]
    assert a["p05"] < a["median"] < a["p95"]
    assert cr["peak_ss_mg_l"] > cr["trough_ss_mg_l"] > 0
    assert 0 <= cr["pta"] <= 1
    params = {p["name"]: p for p in resp["parameters"]}
    for p in params.values():
        assert p["p05"] <= p["median"] <= p["p95"]
    assert params["Vss"]["map"] == pytest.approx(params["V1"]["map"] + params["V2"]["map"])
    # AUC24 median consistent with CL median (daily dose / CL is monotone)
    assert a["median"] == pytest.approx(2500 / params["CL"]["median"], rel=1e-6)
    # window 23.5-47.5 h ends at last level; plausible range for 2500 mg/day
    assert 200 < cr["auc24_last_24h"] < 1000


@pytest.mark.req("REQ-067", "REQ-069")
def test_v1_sensitivity_matches_independent_refit(base_request: dict, monkeypatch: pytest.MonkeyPatch) -> None:
    base_request["options"] = {"seed": 17, "n_samples": 200, "mic_mg_l": 2, "crcl_weight_basis": "ideal"}
    baseline = run_estimate(base_request)
    compared = run_estimate({**base_request, "options": {**base_request["options"], "include_v1_sensitivity": True}})
    comparison = compared.pop("v1_sensitivity")
    compared_provenance = compared.pop("provenance")
    baseline_provenance = baseline.pop("provenance")
    assert compared_provenance["request_sha256"] != baseline_provenance["request_sha256"]
    assert {k: v for k, v in compared_provenance.items() if k != "request_sha256"} == {
        k: v for k, v in baseline_provenance.items() if k != "request_sha256"
    }
    assert compared == baseline
    model = deepcopy(service.load_model())
    assert model["theta"]["V1"]["value"] == comparison["baseline_v1_l"] == 58.4
    assert comparison["baseline_auc24"] == baseline["current_regimen"]["auc24_ss"]["median"]
    model["theta"]["V1"]["value"] = 55.9
    monkeypatch.setattr(service, "load_model", lambda: model)
    independent = run_estimate(base_request)
    assert comparison["alternative_v1_l"] == 55.9
    assert comparison["alternative_auc24"] == independent["current_regimen"]["auc24_ss"]["median"]
    assert comparison["alternative_auc24"] != comparison["baseline_auc24"]


@pytest.mark.req("REQ-067")
def test_v1_sensitivity_without_levels_preserves_prior_clearance(base_request: dict) -> None:
    base_request["options"] = {"include_v1_sensitivity": True}
    base_request["levels"] = []
    comparison = run_estimate(base_request)["v1_sensitivity"]
    assert comparison["alternative_auc24"] == comparison["baseline_auc24"]


@pytest.mark.req("REQ-021", "REQ-040")
def test_curve_and_observations(base_request: dict) -> None:
    resp = run_estimate(base_request)
    c = resp["curve"]
    n = len(c["time_h"])
    assert 100 < n <= 600
    assert all(len(c[k]) == n for k in ("prior_median", "posterior_median", "posterior_p05", "posterior_p95"))
    assert c["time_h"] == sorted(c["time_h"]) and c["time_h"][0] == 0
    assert c["time_h"][-1] == pytest.approx(36 + 12 + 12)  # last start + tau + tau
    for t in (1.5, 13.5, 37.5):  # infusion ends in grid
        assert t in c["time_h"]
    assert all(lo <= m <= hi for lo, m, hi in zip(c["posterior_p05"], c["posterior_median"], c["posterior_p95"],
                                                  strict=True))
    assert c["t0"] == T0.isoformat() and c["last_observation_h"] == 47.5
    obs = resp["observations"]
    assert [o["time_h"] for o in obs] == [38.5, 47.5]
    assert not any(o["during_infusion"] for o in obs)
    assert resp["target_band_mg_l"] == pytest.approx({"low": 400 / 24, "high": 600 / 24})


def forecast_request(base_request: dict) -> dict:
    base_request["forecast"] = {
        "start_time": at(48),
        "proposed_regimen": {
            "dose_mg": 1000.0,
            "first_dose_time": at(48),
            "interval_h": 12.0,
            "infusion_duration_h": 1.0,
            "number_of_doses": 4,
        },
    }
    return base_request


@pytest.mark.req("REQ-070")
def test_forecast_is_paired_deterministic_and_preserves_base_estimate(base_request: dict) -> None:
    baseline = run_estimate(base_request)
    forecasted = run_estimate(forecast_request(base_request))
    assert_valid(forecasted)
    forecast = forecasted.pop("forecast")
    forecast_provenance = forecasted.pop("provenance")
    baseline_provenance = baseline.pop("provenance")
    assert forecast_provenance["request_sha256"] != baseline_provenance["request_sha256"]
    assert {k: v for k, v in forecast_provenance.items() if k != "request_sha256"} == {
        k: v for k, v in baseline_provenance.items() if k != "request_sha256"
    }
    assert forecasted == baseline
    assert forecast["start_time"] == at(48).isoformat()
    assert forecast["time_h"][0] == 0.0 and forecast["time_h"][-1] == 48.0
    assert 24.0 in forecast["time_h"]
    no_dose = forecast["no_additional_doses"]
    proposed = forecast["proposed_regimen"]
    n = len(forecast["time_h"])
    for scenario in (no_dose, proposed):
        assert all(len(scenario[k]) == n for k in
                   ("concentration_median", "concentration_p05", "concentration_p95"))
        assert all(lo <= med <= hi for lo, med, hi in zip(
            scenario["concentration_p05"], scenario["concentration_median"],
            scenario["concentration_p95"], strict=True))
        for key in ("auc_0_24", "auc_0_48"):
            assert scenario[key]["p05"] <= scenario[key]["median"] <= scenario[key]["p95"]
        assert scenario["auc_0_48"]["median"] > scenario["auc_0_24"]["median"] > 0
    assert no_dose["concentration_median"][0] == pytest.approx(proposed["concentration_median"][0])
    i24 = forecast["time_h"].index(24.0)
    assert no_dose["concentration_median"][0] > no_dose["concentration_median"][i24] \
        > no_dose["concentration_median"][-1]
    assert proposed["concentration_median"][-1] > no_dose["concentration_median"][-1]
    assert proposed["auc_0_24"]["median"] > no_dose["auc_0_24"]["median"]
    assert proposed["dose_start_times"] == [at(h).isoformat() for h in (48, 60, 72, 84)]
    assert forecast["recorded_doses"] == [
        {
            "dose_mg": float(dose["dose_mg"]),
            "start_time": dose["start_time"].isoformat(),
            "infusion_duration_h": float(dose["infusion_duration_h"]),
        }
        for dose in base_request["doses"]
    ]
    assert run_estimate(base_request)["forecast"] == forecast


@pytest.mark.req("REQ-070")
def test_forecast_auc_integrates_each_posterior_sample_over_exact_windows() -> None:
    grid = np.linspace(0.0, 48.0, 481)
    doses = np.array([[0.0, 1000.0, 1.0]])
    samples = np.array([[4.0, 40.0, 5.0, 30.0], [5.0, 42.0, 5.0, 32.0], [6.0, 44.0, 5.0, 34.0]])
    ps = service.Params(*(samples[:, i : i + 1] for i in range(4)))
    got = service._forecast_scenario(grid, doses, ps, 0.0)
    curves = service.conc_2cmt_grid(grid, doses, *ps)
    expected24 = service.trapezoid(curves[:, grid <= 24.0], grid[grid <= 24.0], axis=1)
    expected48 = service.trapezoid(curves, grid, axis=1)
    assert got["auc_0_24"] == pytest.approx(service._interval(expected24))
    assert got["auc_0_48"] == pytest.approx(service._interval(expected48))


@pytest.mark.req("REQ-070")
def test_forecast_is_omitted_for_degenerate_fit(base_request: dict, monkeypatch: pytest.MonkeyPatch) -> None:
    original = service.estimate

    def degenerate(*args: Any, **kwargs: Any) -> Any:
        post = original(*args, **kwargs)
        return type(post)(**{**post.__dict__, "degenerate": True})

    monkeypatch.setattr(service, "estimate", degenerate)
    response = run_estimate(forecast_request(base_request))
    assert "forecast" not in response
    assert any(w["code"] == "numerical_issue" and w["severity"] == "critical" for w in response["warnings"])


@pytest.mark.req("REQ-021")
def test_options_and_naive_times(base_request: dict) -> None:
    naive = json.loads(json.dumps(base_request, default=lambda d: d.astimezone(UTC).replace(tzinfo=None).isoformat()))
    base_request["options"] = {"target_auc_low": 400, "target_auc_high": 600, "mic_mg_l": 1, "n_samples": 1000,
                               "seed": 20240101, "crcl_weight_basis": "actual"}
    a, b = run_estimate(base_request), run_estimate(naive)
    assert a["parameters"] == b["parameters"]
    assert b["curve"]["t0"] == "2024-01-01T08:00:00"
    base_request["options"] = {"mic_mg_l": 2, "crcl_weight_basis": "ideal"}
    c = run_estimate(base_request)
    assert c["target"] == {"auc_low": 400, "auc_high": 600, "mic_mg_l": 2}
    assert c["target_band_mg_l"]["low"] == pytest.approx(800 / 24)
    assert c["crcl"]["weight_basis"] == "ideal"


@pytest.mark.req("REQ-020", "REQ-010")
def test_prior_only_warning(base_request: dict) -> None:
    base_request["levels"] = []
    resp = run_estimate(base_request)
    assert resp["method"] == "prior"
    assert codes(resp) == ["prior_only"] and find(resp, "prior_only")[0]["severity"] == "info"
    assert resp["curve"]["last_observation_h"] is None
    for p in resp["parameters"]:
        assert p["map"] == pytest.approx(p["typical"])
    del base_request["levels"]
    assert run_estimate(base_request)["method"] == "prior"


@pytest.mark.req("REQ-005")
def test_dialysis_check(base_request: dict) -> None:
    base_request["patient"]["on_hemodialysis"] = True
    hd = find(run_estimate(base_request), "dialysis_check")
    assert sorted(w["severity"] for w in hd) == ["info", "warning"]
    assert all(w["field"] == "patient.on_hemodialysis" for w in hd)
    base_request["patient"]["scr_mg_dl"] = 6.0
    assert [w["severity"] for w in find(run_estimate(base_request), "dialysis_check")] == ["info"]
    base_request["patient"].update(on_hemodialysis=False, scr_mg_dl=7.0)
    w = find(run_estimate(base_request), "dialysis_check")
    assert len(w) == 1 and w[0]["severity"] == "warning" and "7" in w[0]["message"]


@pytest.mark.req("REQ-006")
@pytest.mark.parametrize(("scr_h", "stale"), [(-2.0, True), (-0.5, False), (47.5 + 24.5, True), (47.5 + 23, False)])
def test_stale_scr(base_request: dict, scr_h: float, stale: bool) -> None:
    # latest event = level at 47.5 h; > 48 h before or > 24 h after is stale
    base_request["patient"]["scr_measured_at"] = at(scr_h)
    w = find(run_estimate(base_request), "stale_scr")
    assert bool(w) == stale
    if stale:
        assert w[0]["field"] == "patient.scr_measured_at" and w[0]["severity"] == "warning"


@pytest.mark.req("REQ-007")
def test_level_during_infusion(base_request: dict) -> None:
    base_request["levels"].append({"time": at(36.75), "concentration_mg_l": 20.0})
    resp = run_estimate(base_request)
    w = find(resp, "level_during_infusion")
    assert len(w) == 1 and w[0]["field"] == "levels.2.time"
    assert [o["during_infusion"] for o in resp["observations"]] == [False, False, True]


@pytest.mark.req("REQ-008")
def test_outside_population(base_request: dict) -> None:
    base_request["patient"]["weight_kg"] = 30  # studied min 33 kg
    w = find(run_estimate(base_request), "outside_population")
    assert [x["field"] for x in w] == ["patient.weight_kg"] and "33" in w[0]["message"]
    # model CrCl < 4 mL/min: 100 y 40 kg SCr 10 -> 40*40/720 = 2.2
    base_request["patient"].update(age_years=100, weight_kg=40, scr_mg_dl=10, on_hemodialysis=True)
    w = find(run_estimate(base_request), "outside_population")
    assert any("CrCl" in x["message"] for x in w)


@pytest.mark.req("REQ-009")
def test_poor_fit(base_request: dict) -> None:
    base_request["levels"].append({"time": at(46.0), "concentration_mg_l": 95.0})
    w = find(run_estimate(base_request), "poor_fit")
    assert w and all(x["severity"] == "warning" for x in w)
    assert "levels.2.concentration_mg_l" in [x["field"] for x in w]


@pytest.mark.req("REQ-012")
def test_crcl_capped(base_request: dict) -> None:
    base_request["patient"].update(age_years=25, scr_mg_dl=0.6)  # 115*80/43.2 = 213
    resp = run_estimate(base_request)
    w = find(resp, "crcl_capped")
    assert len(w) == 1 and w[0]["severity"] == "info" and "213" in w[0]["message"] and "150" in w[0]["message"]
    assert resp["crcl"]["crcl_model_ml_min"] == 150
    base_request["patient"].update(age_years=70, scr_mg_dl=0.7)  # floor
    w = find(run_estimate(base_request), "crcl_capped")
    assert len(w) == 1 and "floor" in w[0]["message"]


@pytest.mark.req("REQ-040")
def test_extrapolation(base_request: dict) -> None:
    base_request["doses"] = [{"start_time": at(24 * i), "dose_mg": 1500, "infusion_duration_h": 1.5} for i in range(7)]
    base_request["levels"] = [{"time": at(23.5), "concentration_mg_l": 12.0}]
    base_request["patient"]["scr_measured_at"] = at(140)
    w = find(run_estimate(base_request), "extrapolation")
    assert len(w) == 1 and w[0]["field"] == "levels.0.time" and "120.5" in w[0]["message"]
    base_request["levels"] = [{"time": at(48.5), "concentration_mg_l": 12.0}]  # 95.5 h before last dose
    assert not find(run_estimate(base_request), "extrapolation")


@pytest.mark.req("REQ-041")
def test_low_concentration(base_request: dict) -> None:
    base_request["levels"][1]["concentration_mg_l"] = 1.5
    w = find(run_estimate(base_request), "low_concentration")
    assert len(w) == 1 and w[0]["severity"] == "info" and w[0]["field"] == "levels.1.concentration_mg_l"


EDGE_CASES: dict[str, dict[str, Any]] = {
    "single_dose_24h_infusion": {"doses": [{"start_time": at(0), "dose_mg": 4000, "infusion_duration_h": 24}],
                                 "levels": [{"time": at(0), "concentration_mg_l": 0.1}]},
    "60_doses_10_levels": {
        "doses": [{"start_time": at(8 * i), "dose_mg": 4000, "infusion_duration_h": 0.25} for i in range(60)],
        "levels": [{"time": at(48 * i + 7.9), "concentration_mg_l": 150} for i in range(10)]},
    "overlapping_close_doses": {
        "doses": [{"start_time": at(0), "dose_mg": 100, "infusion_duration_h": 24},
                  {"start_time": at(0.1), "dose_mg": 100, "infusion_duration_h": 24}],
        "levels": [{"time": at(0.05), "concentration_mg_l": 140}]},
    "out_of_order_doses": {
        "doses": [{"start_time": at(400), "dose_mg": 1000, "infusion_duration_h": 1},
                  {"start_time": at(0), "dose_mg": 1000, "infusion_duration_h": 1}],
        "levels": [{"time": at(2), "concentration_mg_l": 0.5}]},
}


@pytest.mark.req("REQ-021", "REQ-026")
@pytest.mark.parametrize("case", list(EDGE_CASES))
@pytest.mark.parametrize("patient", [
    {"age_years": 100, "sex": "female", "weight_kg": 30, "height_cm": 120, "scr_mg_dl": 15, "on_hemodialysis": True},
    {"age_years": 18, "sex": "male", "weight_kg": 250, "height_cm": 230, "scr_mg_dl": 0.1, "on_hemodialysis": False},
])
def test_extreme_valid_inputs_do_not_crash(base_request: dict, case: str, patient: dict) -> None:
    base_request["patient"].update(patient)
    base_request.update(EDGE_CASES[case])
    base_request["options"] = {"n_samples": 200, "mic_mg_l": 4, "target_auc_low": 200, "target_auc_high": 1000}
    resp = run_estimate(base_request)
    assert_valid(resp)
    assert len(resp["curve"]["time_h"]) <= 600
    withheld = any(w["code"] == "numerical_issue" and w["severity"] == "critical" for w in resp["warnings"])
    assert len(resp["recommendations"]) == 0 if withheld else 1 <= len(resp["recommendations"]) <= 12


@pytest.mark.req("REQ-021")
def test_performance_three_levels_1000_samples(base_request: dict) -> None:
    base_request["levels"].insert(0, {"time": at(14.0), "concentration_mg_l": 26.0})
    base_request["options"] = {"n_samples": 1000}
    run_estimate(base_request)  # warm imports
    start = time.perf_counter()
    run_estimate(base_request)
    elapsed = time.perf_counter() - start
    print(f"run_estimate 3 levels 1000 samples: {elapsed:.3f} s")
    assert elapsed < 3.0


# two-level log-linear auc beside the bayesian auc (REQ-065, REQ-066)

@pytest.mark.req("REQ-065", "REQ-026")
def test_two_level_auc_in_response(base_request: dict) -> None:
    resp = run_estimate(base_request)
    assert_valid(resp)
    t = resp["two_level_auc"]
    assert t["reason"] is None
    # peak 30 at 2.5 h and trough 14 at 11.5 h after the 4th dose (q12h, 1.5 h infusion), recomputed here
    kel = math.log(30 / 14) / 9
    cmax, cmin = 30 * math.exp(kel * 1.0), 14 * math.exp(-kel * 0.5)
    assert t["kel_per_h"] == pytest.approx(kel, rel=1e-12)
    assert t["auc24"] == pytest.approx(2 * (1.5 * (cmax + cmin) / 2 + (cmax - cmin) / kel), rel=1e-12)
    bayes = resp["current_regimen"]["auc24_ss"]["median"]
    assert t["relative_difference"] == pytest.approx(t["auc24"] / bayes - 1, rel=1e-12)
    assert "auc_method_disagreement" not in codes(resp)


@pytest.mark.req("REQ-065")
def test_two_level_auc_needs_current_regimen(base_request: dict) -> None:
    # dose raised after the levels: log-linear auc describes the old regimen, so it is not compared
    base_request["doses"].append({"start_time": at(48), "dose_mg": 1500, "infusion_duration_h": 1.5})
    t = run_estimate(base_request)["two_level_auc"]
    assert t["auc24"] is None and t["relative_difference"] is None
    assert t["reason"] == "levels were drawn on 1250 mg q12h, not the current regimen"


@pytest.mark.req("REQ-065")
def test_two_level_auc_reason_without_two_levels(base_request: dict) -> None:
    base_request["levels"] = base_request["levels"][1:]
    resp = run_estimate(base_request)
    assert_valid(resp)
    assert resp["two_level_auc"]["auc24"] is None and "needs a peak and a trough" in resp["two_level_auc"]["reason"]


@pytest.mark.req("REQ-066")
def test_dose_entry_error_raises_disagreement_warning(base_request: dict) -> None:
    # same levels, every dose charted as 2500 mg instead of 1250: the log-linear auc uses only levels and times,
    # the bayesian auc also uses the dose record
    for d in base_request["doses"]:
        d["dose_mg"] = 2500
    base_request["options"] = {"n_samples": 200}
    resp = run_estimate(base_request)
    assert_valid(resp)
    (w,) = find(resp, "auc_method_disagreement")
    assert w["severity"] == "warning" and w["field"] == "levels"
    assert resp["two_level_auc"]["relative_difference"] < -0.30
    assert f"{resp['two_level_auc']['auc24']:.0f} mg*h/L" in w["message"] and "(limit 30%)" in w["message"]


@pytest.mark.req("REQ-066")
@pytest.mark.parametrize("above", [False, True])
def test_disagreement_threshold_boundary(base_request: dict, monkeypatch: pytest.MonkeyPatch, above: bool) -> None:
    # threshold placed exactly at this case's |difference|: equal is quiet, one ulp below warns
    base_request["options"] = {"n_samples": 200}
    d = abs(run_estimate(base_request)["two_level_auc"]["relative_difference"])
    monkeypatch.setattr(service, "AUC_METHOD_DISAGREEMENT", float(np.nextafter(d, 0)) if above else d)
    assert bool(find(run_estimate(base_request), "auc_method_disagreement")) is above
