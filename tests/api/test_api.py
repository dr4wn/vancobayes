import copy
import json
from functools import cache
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator, ValidationError

from api.app import DISCLAIMER, app, model_info
from api.core import MAX_BODY_BYTES, handle
from api.samples import SAMPLES
from api.schemas import EstimateRequest, cross_field_errors

client = TestClient(app)
SPEC = yaml.safe_load((Path(__file__).parents[2] / "api" / "openapi.yaml").read_text())
SAMPLE = {s["id"]: s["request"] for s in SAMPLES}
FORECAST = {
    "start_time": "2026-03-04T11:00:00Z",
    "proposed_regimen": {
        "dose_mg": 1000.0,
        "first_dose_time": "2026-03-04T11:00:00Z",
        "interval_h": 12.0,
        "infusion_duration_h": 1.0,
        "number_of_doses": 4,
    },
}


def body(sample: str = "stable") -> dict[str, Any]:
    return copy.deepcopy(SAMPLE[sample])


def put(d: Any, path: tuple[Any, ...], v: Any) -> Any:
    for k in path[:-1]:
        d = d.setdefault(k, {}) if isinstance(k, str) else d[k]
    d[path[-1]] = v


def validate(data: Any, schema_name: str | None = None, schema: dict[str, Any] | None = None) -> None:
    root = {**(schema or {"$ref": f"#/components/schemas/{schema_name}"}), "components": SPEC["components"]}
    Draft202012Validator(root).validate(data)


def errors(resp: Any) -> list[dict[str, Any]]:
    assert resp.status_code == 422, resp.text
    validate(resp.json(), "ValidationErrorResponse")
    return resp.json()["detail"]


@cache
def estimate(sample: str) -> dict[str, Any]:
    r = client.post("/api/estimate", json=SAMPLE[sample])
    assert r.status_code == 200, r.text
    return r.json()


def codes(resp: dict[str, Any]) -> set[str]:
    return {w["code"] for w in resp["warnings"]}


# safety and labeling

@pytest.mark.req("REQ-001")
def test_disclaimer_on_all_object_responses() -> None:
    assert client.get("/api/health").json()["disclaimer"] == DISCLAIMER
    assert client.get("/api/model").json()["disclaimer"] == DISCLAIMER
    assert estimate("stable")["disclaimer"] == DISCLAIMER
    assert DISCLAIMER == "Educational demo. Not for clinical use."


# (path, min, max, unit, step) for every bounded field
BOUNDED = [
    (("patient", "age_years"), 18, 100, "years"),
    (("patient", "weight_kg"), 30, 250, "kg"),
    (("patient", "height_cm"), 120, 230, "cm"),
    (("patient", "scr_mg_dl"), 0.1, 15, "mg/dL"),
    (("doses", 0, "dose_mg"), 100, 4000, "mg"),
    (("doses", 0, "infusion_duration_h"), 0.25, 24, "h"),
    (("levels", 0, "concentration_mg_l"), 0, 150, "mg/L"),
    (("options", "target_auc_low"), 200, 800, "mg*h/L"),
    (("options", "target_auc_high"), 200, 1000, "mg*h/L"),
    (("options", "mic_mg_l"), 0.25, 4, "mg/L"),
    (("options", "n_samples"), 200, 5000, ""),
]
OUT_OF_RANGE = [
    pytest.param(path, v, lo, hi, unit, id=f"{path[-1]}={v}")
    for path, lo, hi, unit in BOUNDED
    for v in ((lo - 1, hi + 1) if path[-1] == "n_samples" else (lo - 0.01 if lo else 0, hi + 0.01))
]


@pytest.mark.req("REQ-002")
@pytest.mark.parametrize("path,value,lo,hi,unit", OUT_OF_RANGE)
def test_out_of_range_rejected_with_field_and_range(path: tuple[Any, ...], value: float, lo: float,
                                                    hi: float, unit: str) -> None:
    b = body()
    put(b, path, value)
    [e] = errors(client.post("/api/estimate", json=b))
    assert e["loc"] == ["body", *path]
    name = path[-1]
    assert name in e["msg"]
    assert f"{lo:g}" in e["msg"] and f"{hi:g}" in e["msg"] and unit in e["msg"]


@pytest.mark.req("REQ-002")
@pytest.mark.parametrize("path,lo,hi,unit", BOUNDED, ids=[p[0][-1] for p in BOUNDED])
def test_range_boundaries_accepted(path: tuple[Any, ...], lo: float, hi: float, unit: str) -> None:
    name = path[-1]
    # concentration min is exclusive; target_auc_high=200 leaves no valid low
    lows = {"concentration_mg_l": [0.01], "target_auc_high": []}.get(name, [lo])
    for v in [hi, *lows]:
        b = body()
        put(b, path, v)
        if name == "target_auc_low":
            put(b, ("options", "target_auc_high"), 1000)
        if name == "target_auc_high":
            put(b, ("options", "target_auc_low"), 200)
        req = EstimateRequest.model_validate(b)
        assert cross_field_errors(req) == []


@pytest.mark.req("REQ-002")
def test_scr_umol_hint() -> None:
    b = body()
    b["patient"]["scr_mg_dl"] = 88
    [e] = errors(client.post("/api/estimate", json=b))
    assert "umol/L" in e["msg"] and "88.4" in e["msg"]


@pytest.mark.req("REQ-003")
def test_dose_in_grams_rejected_with_hint() -> None:
    b = body()
    b["doses"][2]["dose_mg"] = 1.5
    [e] = errors(client.post("/api/estimate", json=b))
    assert e["loc"] == ["body", "doses", 2, "dose_mg"]
    assert "milligrams" in e["msg"] and "grams" in e["msg"] and "1500 mg" in e["msg"]


def _case(mut: Any) -> dict[str, Any]:
    b = body()
    mut(b)
    return b


REJECTS = {
    "unknown_field": (lambda b: b["patient"].update(bmi=25), ["body", "patient", "bmi"]),
    "unknown_top_field": (lambda b: b.update(extra=1), ["body", "extra"]),
    "missing_field": (lambda b: b["patient"].pop("weight_kg"), ["body", "patient", "weight_kg"]),
    "missing_doses": (lambda b: b.pop("doses"), ["body", "doses"]),
    "empty_doses": (lambda b: b.update(doses=[]), ["body", "doses"]),
    "missing_on_hemodialysis": (lambda b: b["patient"].pop("on_hemodialysis"),
                                ["body", "patient", "on_hemodialysis"]),
    "string_for_number": (lambda b: b["patient"].update(weight_kg="82"), ["body", "patient", "weight_kg"]),
    "yes_for_boolean": (lambda b: b["patient"].update(on_hemodialysis="yes"),
                        ["body", "patient", "on_hemodialysis"]),
    "int_for_boolean": (lambda b: b["patient"].update(on_hemodialysis=0),
                        ["body", "patient", "on_hemodialysis"]),
    "bool_for_number": (lambda b: b["doses"][0].update(dose_mg=True), ["body", "doses", 0, "dose_mg"]),
    "bad_sex": (lambda b: b["patient"].update(sex="M"), ["body", "patient", "sex"]),
    "bad_datetime": (lambda b: b["levels"][1].update(time="yesterday"), ["body", "levels", 1, "time"]),
    "level_before_first_dose": (lambda b: b["levels"][1].update(time="2026-03-02T07:00:00Z"),
                                ["body", "levels", 1, "time"]),
    "level_before_first_dose_offset": (lambda b: b["levels"][0].update(time="2026-03-02T09:30:00+02:00"),
                                       ["body", "levels", 0, "time"]),
    "duplicate_dose_times": (lambda b: b["doses"][3].update(start_time=b["doses"][1]["start_time"]),
                             ["body", "doses", 3, "start_time"]),
    "auc_low_ge_high": (lambda b: b.update(options={"target_auc_low": 600, "target_auc_high": 600}),
                        ["body", "options", "target_auc_low"]),
}


@pytest.mark.req("REQ-004")
@pytest.mark.parametrize("name", REJECTS)
def test_invalid_requests_rejected(name: str) -> None:
    mut, loc = REJECTS[name]
    errs = errors(client.post("/api/estimate", json=_case(mut)))
    assert loc in [e["loc"] for e in errs]


@pytest.mark.req("REQ-004")
def test_level_before_first_dose_message_names_level() -> None:
    b = body()
    b["levels"][1]["time"] = "2026-03-01T08:00:00Z"
    [e] = errors(client.post("/api/estimate", json=b))
    assert "levels[1]" in e["msg"] and "first dose" in e["msg"]


@pytest.mark.req("REQ-004")
def test_naive_datetimes_taken_as_utc() -> None:
    b = body()
    # same instant as first dose in naive form: not before first dose
    b["levels"][0]["time"] = "2026-03-02T08:00:00"
    assert cross_field_errors(EstimateRequest.model_validate(b)) == []
    b["levels"][0]["time"] = "2026-03-02T07:59:00"
    assert [e["loc"] for e in cross_field_errors(EstimateRequest.model_validate(b))] == [
        ("body", "levels", 0, "time")
    ]


# api contract

@pytest.mark.req("REQ-026")
def test_get_endpoints_match_contract() -> None:
    validate(client.get("/api/health").json(), "Health")
    validate(client.get("/api/model").json(), "ModelInfo")
    validate(client.get("/api/samples").json(), schema={"type": "array",
                                                        "items": {"$ref": "#/components/schemas/SamplePatient"}})
    r = client.get("/api/openapi.yaml")
    assert r.status_code == 200 and yaml.safe_load(r.text) == SPEC


@pytest.mark.req("REQ-026")
@pytest.mark.parametrize("sample", list(SAMPLE))
def test_estimate_matches_contract(sample: str) -> None:
    validate(estimate(sample), "EstimateResponse")


@pytest.mark.req("REQ-074")
@pytest.mark.parametrize("sample", ["stable", "prior"])
def test_regimen_probability_contract(sample: str) -> None:
    b = body(sample)
    b["options"] = {"mic_mg_l": 2, "target_auc_low": 250, "target_auc_high": 375, "seed": 11}
    result = post_ok(b)
    validate(result, "EstimateResponse")
    current = result["current_regimen"]
    rows = result["recommendations"]
    match = next(r for r in rows if r["dose_mg"] == current["dose_mg"] and r["interval_h"] == current["interval_h"])
    keys = ("p_below_target", "pta", "p_above_target")
    assert all(current[k] == match[k] for k in keys)
    for row in [current, *rows]:
        assert sum(row[k] for k in keys) == pytest.approx(1)
    for row, schema in [(current, "CurrentRegimen"), (rows[0], "Recommendation")]:
        with pytest.raises(ValidationError):
            validate({**row, "p_above_target": 1.01}, schema)
        with pytest.raises(ValidationError):
            validate({k: v for k, v in row.items() if k != "p_below_target"}, schema)


@pytest.mark.req("REQ-026")
def test_engine_failure_is_generic_500(monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(_: Any) -> Any:
        raise RuntimeError("secret internals")

    monkeypatch.setattr("api.app.run_estimate", boom)
    r = TestClient(app, raise_server_exceptions=False).post("/api/estimate", json=body())
    assert r.status_code == 500 and "secret" not in r.text


@pytest.mark.req("REQ-027")
def test_model_metadata_from_model_file() -> None:
    m = client.get("/api/model").json()
    assert m["citation"].startswith("Goti V") and m["doi"] == "10.1097/FTD.0000000000000490"
    params = {p["key"]: p for p in m["parameters"]}
    assert {"CL", "V1", "Q", "V2"} <= params.keys()
    assert params["CL"]["value"] == 4.5 and params["CL"]["unit"] == "L/h"
    assert all(isinstance(p["verified"], bool) for p in m["parameters"])
    assert {i["parameter"] for i in m["iiv"]} == {"CL", "V1", "V2"}
    assert m["residual"]["proportional_cv"] == 0.227 and m["residual"]["additive_sd_mg_l"] == 3.4
    assert m["studied_population"]["n_patients"] == 1812
    raw = model_info()
    assert m["unverified"] == raw["unverified"] and len(m["unverified"]) > 0
    assert m["verification_caveat"]


# samples

@pytest.mark.req("REQ-028")
def test_synthetic_samples() -> None:
    s = client.get("/api/samples").json()
    assert len(s) == 10
    assert {x["id"] for x in s} == {
        "stable", "aki", "hemodialysis", "obesity", "low-scr", "augmented", "ckd", "prior", "delayed", "paired",
    }
    assert all("synthetic" in x["label"].lower() for x in s)


@pytest.mark.req("REQ-028")
@pytest.mark.parametrize("sample", list(SAMPLE))
def test_sample_produces_valid_estimate(sample: str) -> None:
    r = estimate(sample)
    assert r["method"] == ("prior" if sample == "prior" else "map")
    assert r["recommendations"]
    assert "poor_fit" not in codes(r)


@pytest.mark.req("REQ-028")
def test_sample_scenarios() -> None:
    assert SAMPLE["prior"]["doses"] == SAMPLE["stable"]["doses"]
    assert "prior_only" in codes(estimate("prior"))
    assert estimate("paired")["two_level_auc"]["auc24"] > 0
    assert estimate("low-scr")["crcl"]["crcl_model_ml_min"] == pytest.approx(42.5)
    fast = estimate("augmented")
    assert fast["crcl"]["crcl_model_ml_min"] == 150
    assert fast["current_regimen"]["auc24_ss"]["median"] < 400
    first, last = SAMPLE["ckd"]["levels"]
    assert first["concentration_mg_l"] < last["concentration_mg_l"]


@pytest.mark.req("REQ-028")
def test_aki_recommends_less_drug() -> None:
    r = estimate("aki")
    cur, top = r["current_regimen"], r["recommendations"][0]
    cur_daily = cur["dose_mg"] * 24 / cur["interval_h"]
    assert top["interval_h"] > cur["interval_h"] or top["daily_dose_mg"] < cur_daily
    assert cur["auc24_ss"]["median"] > 600


@pytest.mark.req("REQ-028")
def test_hd_offers_q48() -> None:
    assert 48 in {x["interval_h"] for x in estimate("hemodialysis")["recommendations"]}


# warnings end to end

def post_ok(b: dict[str, Any]) -> dict[str, Any]:
    r = client.post("/api/estimate", json=b)
    assert r.status_code == 200, r.text
    return r.json()


@pytest.mark.req("REQ-006")
def test_stale_scr_warning() -> None:
    b = body()
    b["patient"]["scr_measured_at"] = "2026-02-27T08:00:00Z"
    assert "stale_scr" in codes(post_ok(b))


@pytest.mark.req("REQ-007")
def test_level_during_infusion_warning() -> None:
    b = body()
    b["levels"][1]["time"] = "2026-03-04T08:30:00Z"  # 0.5 h into 1.5 h infusion at 48 h
    assert "level_during_infusion" in codes(post_ok(b))


@pytest.mark.req("REQ-008")
def test_outside_population_warning() -> None:
    b = body()
    b["patient"]["weight_kg"] = 31  # studied min 33 kg
    assert "outside_population" in codes(post_ok(b))


@pytest.mark.req("REQ-005")
def test_dialysis_check_warning() -> None:
    def severe(r: dict[str, Any]) -> bool:
        return any(w["code"] == "dialysis_check" and w["severity"] == "warning" for w in r["warnings"])

    assert not severe(estimate("hemodialysis"))
    b = body("hemodialysis")
    b["patient"]["scr_mg_dl"] = 1.0
    assert severe(post_ok(b))
    b = body()
    b["patient"]["scr_mg_dl"] = 7.0
    assert severe(post_ok(b))


@pytest.mark.req("REQ-010")
def test_prior_only_without_levels() -> None:
    b = body()
    b.pop("levels")
    r = post_ok(b)
    assert r["method"] == "prior" and "prior_only" in codes(r)
    assert not r["observations"]


# stable sample with both levels after the 5th dose (48 h): peak 1 h after infusion, trough before 60 h
TWO_LEVEL = [{"time": "2026-03-04T10:30:00Z", "concentration_mg_l": 27.3},
             {"time": "2026-03-04T19:30:00Z", "concentration_mg_l": 14.0}]


@pytest.mark.req("REQ-065", "REQ-026")
def test_two_level_auc_contract_and_round_trip() -> None:
    b = body()
    b["levels"] = TWO_LEVEL
    r = post_ok(b)
    validate(r, "EstimateResponse")
    t = r["two_level_auc"]
    assert t["reason"] is None and 300 < t["auc24"] < 900 and t["cmax_mg_l"] > 27.3 and t["cmin_mg_l"] < 14.0
    assert t["relative_difference"] == pytest.approx(t["auc24"] / r["current_regimen"]["auc24_ss"]["median"] - 1)
    assert json.loads(json.dumps(t)) == t
    # contract rejects drift in the object
    with pytest.raises(ValidationError):
        validate({**t, "extra": 1}, "TwoLevelAuc")
    with pytest.raises(ValidationError):
        validate({k: v for k, v in t.items() if k != "reason"}, "TwoLevelAuc")
    for sample in SAMPLE:
        comparison = estimate(sample)["two_level_auc"]
        if sample in {"low-scr", "augmented", "paired"}:
            assert comparison["reason"] is None and comparison["auc24"] > 0
        else:
            assert comparison["reason"]


# in-browser demo: api/core.handle runs under pyodide and must answer exactly like the server

def _same(path: str, raw: str) -> None:
    r = client.post(path, content=raw, headers={"content-type": "application/json"})
    status, out = handle(path, raw)
    assert (status, json.loads(out)) == (r.status_code, r.json())


PARITY = {
    **{n: _case(m) for n, (m, _) in REJECTS.items()},
    **{p.id: _case(lambda b, v=p.values: put(b, v[0], v[1])) for p in OUT_OF_RANGE},
    "grams": _case(lambda b: b["doses"][2].update(dose_mg=1.5)),
    "umol": _case(lambda b: b["patient"].update(scr_mg_dl=88)),
    "not_an_object": [],
    "valid": _case(lambda b: b.update(options={"n_samples": 200})),
    # peak and trough after the same dose, so the two-level log-linear auc is computed (REQ-065)
    "two_level": _case(lambda b: b.update(levels=TWO_LEVEL, options={"n_samples": 200})),
    "forecast": _case(lambda b: b.update(forecast=FORECAST, options={"n_samples": 200})),
}


@pytest.mark.req("REQ-002", "REQ-004")
@pytest.mark.parametrize("name", PARITY)
def test_browser_handler_matches_server(name: str) -> None:
    _same("/api/estimate", json.dumps(PARITY[name]))


@pytest.mark.req("REQ-065")
def test_browser_handler_matches_server_on_two_level_auc() -> None:
    assert json.loads(handle("/api/estimate", json.dumps(PARITY["two_level"]))[1])["two_level_auc"]["auc24"] > 0
    _same("/api/estimate", json.dumps(PARITY["two_level"]))


@pytest.mark.req("REQ-004")
def test_browser_handler_matches_server_on_raw_bodies() -> None:
    _same("/api/estimate", json.dumps(body()).replace("82", "NaN", 1))
    _same("/api/estimate", " " * (MAX_BODY_BYTES + 1))
    for path in ("/api/model", "/api/samples"):
        assert json.loads(handle(path)[1]) == client.get(path).json()


@pytest.mark.req("REQ-067")
def test_v1_sensitivity_is_opt_in_and_validated_on_both_transports() -> None:
    req = body()
    assert "v1_sensitivity" not in estimate("stable")
    options = req.setdefault("options", {})
    options["include_v1_sensitivity"] = True
    response = client.post("/api/estimate", json=req)
    assert response.status_code == 200
    data = response.json()
    validate(data, "EstimateResponse")
    status, raw = handle("/api/estimate", json.dumps(req))
    assert status == 200 and json.loads(raw) == data
    assert data["v1_sensitivity"]["baseline_auc24"] == data["current_regimen"]["auc24_ss"]["median"]
    options["include_v1_sensitivity"] = "true"
    assert client.post("/api/estimate", json=req).status_code == 422
    assert handle("/api/estimate", json.dumps(req))[0] == 422


@pytest.mark.req("REQ-070")
def test_forecast_is_optional_validated_and_equal_on_both_transports() -> None:
    req = body()
    assert "forecast" not in estimate("stable")
    req["forecast"] = copy.deepcopy(FORECAST)
    response = client.post("/api/estimate", json=req)
    assert response.status_code == 200, response.text
    data = response.json()
    validate(data, "EstimateResponse")
    forecast = data["forecast"]
    assert forecast["start_time"] == "2026-03-04T11:00:00+00:00"
    assert forecast["time_h"][0] == 0 and forecast["time_h"][-1] == 48
    assert forecast["proposed_regimen"]["auc_0_24"]["median"] > forecast["no_additional_doses"]["auc_0_24"]["median"]
    status, raw = handle("/api/estimate", json.dumps(req))
    assert status == 200 and json.loads(raw) == data


@pytest.mark.req("REQ-070")
@pytest.mark.parametrize(("mutate", "loc"), [
    (lambda f: f.update(start_time="2026-03-04T09:00:00Z"), ["body", "forecast", "start_time"]),
    (lambda f: f["proposed_regimen"].update(first_dose_time="2026-03-04T10:00:00Z"),
     ["body", "forecast", "proposed_regimen", "first_dose_time"]),
    (lambda f: f["proposed_regimen"].update(interval_h=4, infusion_duration_h=5),
     ["body", "forecast", "proposed_regimen", "infusion_duration_h"]),
])
def test_forecast_cross_field_errors_are_precise(mutate: Any, loc: list[Any]) -> None:
    req = body()
    req["forecast"] = copy.deepcopy(FORECAST)
    mutate(req["forecast"])
    got = errors(client.post("/api/estimate", json=req))
    assert loc in [e["loc"] for e in got]


@pytest.mark.req("REQ-070")
@pytest.mark.parametrize(("field", "value"), [
    ("dose_mg", 99.99),
    ("dose_mg", 4000.01),
    ("interval_h", 3.99),
    ("interval_h", 48.01),
    ("infusion_duration_h", 0.24),
    ("infusion_duration_h", 24.01),
    ("number_of_doses", 0),
    ("number_of_doses", 61),
    ("number_of_doses", 4.0),
])
def test_forecast_regimen_boundaries_are_rejected(field: str, value: float) -> None:
    req = body()
    req["forecast"] = copy.deepcopy(FORECAST)
    req["forecast"]["proposed_regimen"][field] = value
    got = errors(client.post("/api/estimate", json=req))
    assert ["body", "forecast", "proposed_regimen", field] in [e["loc"] for e in got]


@pytest.mark.req("REQ-070")
@pytest.mark.parametrize("proposal", [
    {"dose_mg": 100, "interval_h": 4, "infusion_duration_h": 0.25, "number_of_doses": 1},
    {"dose_mg": 4000, "interval_h": 48, "infusion_duration_h": 24, "number_of_doses": 60},
])
def test_forecast_regimen_exact_boundaries_are_accepted(proposal: dict[str, float]) -> None:
    req = body()
    req["forecast"] = copy.deepcopy(FORECAST)
    req["forecast"]["proposed_regimen"].update(proposal)
    parsed = EstimateRequest.model_validate(req)
    assert cross_field_errors(parsed) == []
