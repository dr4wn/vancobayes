"""exact-threshold tests: each safety constant pinned from both sides (killed by scripts/mutation_probe.py)"""

import json
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.app import app
from vancobayes import service
from vancobayes.model import load_model
from vancobayes.regimen import optimize

client = TestClient(app, raise_server_exceptions=False)
T0 = datetime(2024, 1, 1, 8, 0, tzinfo=UTC)
EPS_H = 1 / 3600  # one second


def at(h: float) -> str:
    return (T0 + timedelta(hours=h)).isoformat()


def nudge(x: float, up: bool) -> float:
    return float(np.nextafter(x, np.inf if up else -np.inf))


def req(doses: Any = ((0, 1000),), levels: Any = ((6, 10.0),), scr_at: float = 0.0, inf: float = 1.0,
        options: dict[str, Any] | None = None, **pat: Any) -> dict[str, Any]:
    return {
        "patient": {"age_years": 50, "sex": "male", "weight_kg": 80, "height_cm": 178, "scr_mg_dl": 1.0,
                    "scr_measured_at": at(scr_at), "on_hemodialysis": False, **pat},
        "doses": [{"start_time": at(h), "dose_mg": mg, "infusion_duration_h": inf} for h, mg in doses],
        "levels": [{"time": at(h), "concentration_mg_l": c} for h, c in levels],
        "options": {"n_samples": 200, **(options or {})},
    }


def estimate(b: dict[str, Any]) -> dict[str, Any]:
    r = client.post("/api/estimate", json=b)
    assert r.status_code == 200, r.text
    return r.json()


def warned(b: dict[str, Any], code: str, severity: str | None = None, field: str | None = None,
           text: str | None = None) -> bool:
    return any(w["code"] == code and severity in (None, w["severity"]) and field in (None, w["field"])
               and (text is None or text in w["message"]) for w in estimate(b)["warnings"])


# stale scr: > 48 h before latest event, > 24 h after
@pytest.mark.req("REQ-006")
@pytest.mark.parametrize(("scr_at", "flag"), [(-48, False), (-48 - EPS_H, True), (24, False), (24 + EPS_H, True)])
def test_stale_scr_boundaries(scr_at: float, flag: bool) -> None:
    assert warned(req(levels=(), scr_at=scr_at), "stale_scr") is flag


# extrapolation: latest level > 96 h before latest dose
@pytest.mark.req("REQ-040")
@pytest.mark.parametrize(("last", "flag"), [(98, False), (98 + EPS_H, True)])
def test_extrapolation_boundary(last: float, flag: bool) -> None:
    b = req(doses=((0, 1000), (48, 1000), (last, 1000)), levels=((2, 20.0),), scr_at=last)
    assert warned(b, "extrapolation") is flag


# lloq: level < 2 mg/L
@pytest.mark.req("REQ-041")
@pytest.mark.parametrize(("conc", "flag"), [(2.0, False), (nudge(2.0, False), True)])
def test_low_concentration_boundary(conc: float, flag: bool) -> None:
    assert warned(req(levels=((6, conc),)), "low_concentration") is flag


# dialysis plausibility: hd with scr < 2, non-hd with scr > 6
@pytest.mark.req("REQ-005")
@pytest.mark.parametrize(("hd", "scr", "flag"), [
    (True, 2.0, False), (True, nudge(2.0, False), True), (False, 6.0, False), (False, nudge(6.0, True), True)])
def test_dialysis_check_boundaries(hd: bool, scr: float, flag: bool) -> None:
    assert warned(req(on_hemodialysis=hd, scr_mg_dl=scr), "dialysis_check", severity="warning") is flag


# poor fit: |iwres| > 3; iwres not settable over http, so call warning builder directly
@pytest.mark.req("REQ-009")
@pytest.mark.parametrize(("iwres", "flag"), [
    (3.0, False), (nudge(3.0, True), True), (-3.0, False), (nudge(-3.0, False), True)])
def test_poor_fit_boundary(iwres: float, flag: bool) -> None:
    pat = {"age_years": 50, "weight_kg": 80, "scr_mg_dl": 1.0, "on_hemodialysis": False}
    crcl = {"crcl_ml_min": 100.0, "crcl_model_ml_min": 100.0, "floor_applied": False, "cap_applied": False}
    w = service._build_warnings(load_model(), pat, crcl, np.array([[0.0, 1000.0, 1.0]]), np.array([[6.0, 10.0]]),
                                [False], np.array([iwres]), 6.0)
    assert any(x["code"] == "poor_fit" for x in w) is flag


# atypical estimate: |eta / omega| > 2.5; omega patched to 1 so eta is exact z
@pytest.mark.req("REQ-042")
@pytest.mark.parametrize(("z", "flag"), [
    (2.5, False), (nudge(2.5, True), True), (-2.5, False), (nudge(-2.5, False), True)])
@pytest.mark.parametrize("k", [0, 1, 2])
def test_atypical_estimate_boundary(monkeypatch: pytest.MonkeyPatch, k: int, z: float, flag: bool) -> None:
    monkeypatch.setattr(service, "omega2", lambda _: np.ones(3))
    eta = np.zeros(3)
    eta[k] = z
    post = SimpleNamespace(method="map", eta_map=eta, issues=[], degenerate=False)
    w = service._safety_warnings(load_model(), {"weight_kg": 80, "height_cm": 178},
                                 np.array([[0.0, 1000.0, 1.0]]), np.array([0]), post)
    assert any(x["code"] == "atypical_estimate" for x in w) is flag


# bmi outside 15-50 inclusive; height 200 cm makes bmi = weight / 4 exactly
@pytest.mark.req("REQ-043")
@pytest.mark.parametrize(("weight", "flag"), [(60, False), (59.99, True), (200, False), (200.01, True)])
def test_bmi_boundaries(weight: float, flag: bool) -> None:
    b = req(weight_kg=weight, height_cm=200)
    assert warned(b, "input_check", field="patient.weight_kg") is flag


# dose ratio: maintenance dose vs median maintenance, > 4x either way; dose 0 is loading-exempt slot
@pytest.mark.req("REQ-043")
@pytest.mark.parametrize(("base", "last", "flag"), [
    (500, 2000, False), (500, 2001, True), (1000, 250, False), (1000, 249.99, True)])
def test_dose_ratio_boundaries(base: float, last: float, flag: bool) -> None:
    b = req(doses=[(0, 1000)] + [(12 * i, base) for i in (1, 2, 3)] + [(48, last)], levels=((54, 10.0),),
            scr_at=48)
    assert warned(b, "input_check", field="doses.4.dose_mg") is flag


@pytest.mark.req("REQ-043")
def test_loading_exemption_needs_two_following_doses() -> None:
    # 3 doses: first is a possible load, not checked
    assert not warned(req(doses=((0, 2500), (12, 500), (24, 500)), scr_at=24), "input_check")
    # 2 doses: both checked against their median (1650); 400 x 4 < 1650
    assert warned(req(doses=((0, 400), (12, 2900)), scr_at=12), "input_check", field="doses.0.dose_mg")


# dose gap: starts < 4 h apart warn; start before previous infusion ends is critical
@pytest.mark.req("REQ-046")
@pytest.mark.parametrize(("gap", "flag"), [(4, False), (4 - EPS_H, True)])
def test_min_dose_gap_boundary(gap: float, flag: bool) -> None:
    w = [x for x in estimate(req(doses=((0, 1000), (gap, 1000)), levels=((8, 20.0),)))["warnings"]
         if x["code"] == "input_check"]
    assert bool(w) is flag
    assert all(x["severity"] == "warning" and x["field"] == "doses.1.start_time" for x in w)


@pytest.mark.req("REQ-046")
@pytest.mark.parametrize(("start", "flag"), [(6, False), (6 - EPS_H, True)])
def test_overlap_boundary(start: float, flag: bool) -> None:
    b = req(doses=((0, 1000), (start, 1000)), levels=((12, 20.0),), inf=6)
    assert warned(b, "input_check", severity="critical") is flag


# target unreachable: best candidate pta < 0.25; optimizer stubbed to place pta exactly
@pytest.mark.req("REQ-047")
@pytest.mark.parametrize(("pta", "flag"), [(0.25, False), (nudge(0.25, False), True)])
def test_target_unreachable_boundary(monkeypatch: pytest.MonkeyPatch, pta: float, flag: bool) -> None:
    monkeypatch.setattr(service, "optimize", lambda *a, **k: [{"pta": pta / 2}, {"pta": pta}])
    assert warned(req(), "target_unreachable", severity="warning") is flag


# studied population: weight 33-255 kg, model crcl 4-150 mL/min, inclusive
@pytest.mark.req("REQ-008")
@pytest.mark.parametrize(("weight", "flag"), [(33, False), (32.99, True)])
def test_population_weight_boundary(weight: float, flag: bool) -> None:
    assert warned(req(weight_kg=weight, height_cm=140), "outside_population", field="patient.weight_kg") is flag


@pytest.mark.req("REQ-008")
@pytest.mark.parametrize(("pat", "flag"), [
    ({"age_years": 68, "weight_kg": 40, "height_cm": 150, "scr_mg_dl": 10.0}, False),  # cg = 4.0
    ({"age_years": 68, "weight_kg": 40, "height_cm": 150, "scr_mg_dl": 10.01}, True),
    ({"age_years": 20, "scr_mg_dl": 0.5}, False),  # capped at 150 = studied max
])
def test_population_crcl_boundary(pat: dict[str, Any], flag: bool) -> None:
    assert warned(req(**pat), "outside_population", text="Model CrCl") is flag


# crcl: scr floored to 1.0 when age >= 65 and scr < 1.0; cap 150 flagged only when exceeded
@pytest.mark.req("REQ-012")
@pytest.mark.parametrize(("age", "scr", "flag"), [
    (65, 1.0, False), (65, 0.99, True), (65, 0.8, True), (64.99, 0.8, False)])
def test_scr_floor_boundaries(age: float, scr: float, flag: bool) -> None:
    d = estimate(req(age_years=age, scr_mg_dl=scr))
    assert any(w["code"] == "crcl_capped" for w in d["warnings"]) is flag
    assert d["crcl"]["crcl_model_ml_min"] < 150


@pytest.mark.req("REQ-012")
@pytest.mark.parametrize(("weight", "flag"), [(120, False), (120.01, True)])
def test_crcl_cap_boundary(weight: float, flag: bool) -> None:
    d = estimate(req(weight_kg=weight, height_cm=180))  # (140 - 50) x 120 / 72 = 150 exactly
    assert any(w["code"] == "crcl_capped" for w in d["warnings"]) is flag
    assert d["crcl"]["crcl_model_ml_min"] == 150


# schema: every range end accepted, just outside rejected
LOWS = {"patient": {"age_years": 18, "weight_kg": 30, "height_cm": 120, "scr_mg_dl": 0.1},
        "dose": {"dose_mg": 100, "infusion_duration_h": 0.25}, "level": {"concentration_mg_l": 0.001},
        "options": {"target_auc_low": 200, "mic_mg_l": 0.25, "n_samples": 200, "seed": 0}}
HIGHS = {"patient": {"age_years": 100, "weight_kg": 250, "height_cm": 230, "scr_mg_dl": 15},
         "dose": {"dose_mg": 4000, "infusion_duration_h": 24}, "level": {"concentration_mg_l": 150},
         "options": {"target_auc_low": 800, "target_auc_high": 1000, "mic_mg_l": 4, "n_samples": 5000,
                     "seed": 2**32 - 1}}


def with_values(v: dict[str, dict[str, Any]], n_doses: int = 1, n_levels: int = 1) -> dict[str, Any]:
    b = req(doses=[(24 * i, 1000) for i in range(n_doses)], levels=[(24 * i + 1, 10.0) for i in range(n_levels)],
            options=v["options"], **v["patient"])
    for d in b["doses"]:
        d.update(v["dose"])
    for lv in b["levels"]:
        lv.update(v["level"])
    return b


@pytest.mark.req("REQ-002")
def test_all_lower_range_ends_accepted() -> None:
    estimate(with_values(LOWS))


@pytest.mark.req("REQ-002", "REQ-049")
def test_all_upper_range_ends_and_list_sizes_accepted() -> None:
    estimate(with_values(HIGHS, n_doses=60, n_levels=10))


@pytest.mark.req("REQ-002")
@pytest.mark.parametrize(("n_doses", "n_levels", "loc"), [(61, 1, "doses"), (1, 11, "levels"), (0, 0, "doses")])
def test_list_sizes_rejected(n_doses: int, n_levels: int, loc: str) -> None:
    b = req(doses=[(24 * i, 1000) for i in range(n_doses)], levels=[(24 * i + 1, 10.0) for i in range(n_levels)])
    r = client.post("/api/estimate", json=b)
    assert r.status_code == 422 and r.json()["detail"][0]["loc"] == ["body", loc]


OUTSIDE = [
    ("patient", "age_years", 17.99), ("patient", "age_years", 100.01),
    ("patient", "weight_kg", 29.99), ("patient", "weight_kg", 250.01),
    ("patient", "height_cm", 119.99), ("patient", "height_cm", 230.01),
    ("patient", "scr_mg_dl", nudge(0.1, False)), ("patient", "scr_mg_dl", nudge(15, True)),
    ("dose", "dose_mg", nudge(100, False)), ("dose", "dose_mg", nudge(4000, True)),
    ("dose", "infusion_duration_h", nudge(0.25, False)), ("dose", "infusion_duration_h", nudge(24, True)),
    ("level", "concentration_mg_l", 0), ("level", "concentration_mg_l", nudge(150, True)),
    ("options", "target_auc_low", nudge(200, False)), ("options", "target_auc_low", nudge(800, True)),
    ("options", "target_auc_high", nudge(200, False)), ("options", "target_auc_high", nudge(1000, True)),
    ("options", "mic_mg_l", nudge(0.25, False)), ("options", "mic_mg_l", nudge(4, True)),
    ("options", "n_samples", 199), ("options", "n_samples", 5001),
    ("options", "seed", -1), ("options", "seed", 2**32),
]


@pytest.mark.req("REQ-002")
@pytest.mark.parametrize(("part", "field", "value"), OUTSIDE, ids=[f"{f}={v!r}" for _, f, v in OUTSIDE])
def test_just_outside_range_rejected(part: str, field: str, value: float) -> None:
    b = with_values({"patient": {}, "dose": {}, "level": {}, "options": {}} | {part: {field: value}})
    r = client.post("/api/estimate", json=b)
    assert r.status_code == 422, r.text
    assert [e["loc"][-1] for e in r.json()["detail"]] == [field]


@pytest.mark.req("REQ-004")
@pytest.mark.parametrize(("low", "high", "ok"), [(200, nudge(200, True), True), (200, 200, False)])
def test_target_order_boundary(low: float, high: float, ok: bool) -> None:
    r = client.post("/api/estimate", json=req(options={"target_auc_low": low, "target_auc_high": high}))
    assert (r.status_code == 200) is ok
    if not ok:
        assert [e["type"] for e in r.json()["detail"]] == ["target_range_order"]


# gaps found by independent mutation run, mirrored in scripts/mutation_probe.py


# reference median skips loading slot: 3000 load would lift median of all to 650 and hide 1050 vs 250
@pytest.mark.req("REQ-043")
def test_dose_ratio_reference_excludes_loading_dose() -> None:
    b = req(doses=((0, 3000), (12, 250), (24, 250), (36, 1050)), scr_at=36)
    assert warned(b, "input_check", field="doses.3.dose_mg")


# gap warning field uses request index, not sorted position
@pytest.mark.req("REQ-046")
def test_dose_gap_field_uses_request_index() -> None:
    w = [x for x in estimate(req(doses=((2, 1000), (0, 1000)), levels=((8, 20.0),)))["warnings"]
         if x["code"] == "input_check"]
    assert [(x["field"], x["severity"]) for x in w] == [("doses.0.start_time", "warning")]


# open interval: trough at next dose start and peak at infusion end are not during infusion
@pytest.mark.req("REQ-007")
@pytest.mark.parametrize(("t", "flag"), [(12, False), (12 + EPS_H, True), (13 - EPS_H, True), (13, False)])
def test_level_during_infusion_open_interval(t: float, flag: bool) -> None:
    b = req(doses=((0, 1000), (12, 1000)), levels=((t, 15.0),), scr_at=12)
    assert warned(b, "level_during_infusion", field="levels.0.time") is flag


# non-degenerate numerical issues surface as plain warnings, recommendations kept
@pytest.mark.req("REQ-044")
def test_numerical_issue_warning_per_issue() -> None:
    post = SimpleNamespace(method="prior", issues=("hessian regularized", "ess low"), degenerate=False)
    w = service._safety_warnings(load_model(), {"weight_kg": 80, "height_cm": 178},
                                 np.array([[0.0, 1000.0, 1.0]]), np.array([0]), post)
    got = [(x["code"], x["severity"]) for x in w]
    assert got == [("numerical_issue", "warning")] * 2
    assert "hessian regularized" in w[0]["message"] and "ess low" in w[1]["message"]


def _samples(cl: np.ndarray) -> SimpleNamespace:
    n = len(cl)
    return SimpleNamespace(samples=np.column_stack([cl, np.full(n, 60.0), np.full(n, 6.0), np.full(n, 60.0)]))


# sort: pta rounded to 0.01 desc, unflagged first, |median auc/mic - mid| asc, longer tau
@pytest.mark.req("REQ-023")
@pytest.mark.parametrize("cl", [
    np.r_[np.full(997, 7.0), np.full(3, 6.0)],  # pta 1.0 vs 0.997 tie after rounding
    np.full(1000, 9.0),  # 4500 mg/day flagged but exactly on target midpoint
], ids=["pta_rounding", "flags"])
def test_recommendation_sort_order(cl: np.ndarray) -> None:
    recs = optimize(_samples(cl), 100.0, False)
    keys = [(-round(r["pta"], 2), bool(r["flags"]), abs(r["auc24"]["median"] - 500.0), -r["interval_h"])
            for r in recs]
    assert keys == sorted(keys)
    # non-vacuous: a tie the mutated key would break differently
    top = [r for r in recs if round(r["pta"], 2) == 1.0]
    assert len({r["pta"] for r in top}) > 1 or len({bool(r["flags"]) for r in top}) > 1


# 1 MB pinned as literal (test_limits derives sizes from MAX_BODY_BYTES, so a shifted constant passes)
@pytest.mark.req("REQ-048")
@pytest.mark.parametrize(("size", "status"), [(1_048_576, 200), (1_048_577, 413)])
def test_body_limit_is_one_mib(size: int, status: int) -> None:
    raw = json.dumps(req()).encode()
    r = client.post("/api/estimate", content=raw + b" " * (size - len(raw)),
                    headers={"Content-Type": "application/json"})
    assert r.status_code == status, r.text
