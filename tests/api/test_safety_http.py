import copy
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.app import app
from api.samples import SAMPLES
from vancobayes import service

client = TestClient(app, raise_server_exceptions=False)
SAMPLE = {s["id"]: s["request"] for s in SAMPLES}


def body(sample: str = "stable") -> dict[str, Any]:
    return copy.deepcopy(SAMPLE[sample])


def codes(r: Any) -> list[str]:
    assert r.status_code == 200, r.text
    return [w["code"] for w in r.json()["warnings"]]


@pytest.mark.req("REQ-042")
def test_level_entered_5x_flags_atypical_estimate() -> None:
    b = body()
    assert "atypical_estimate" not in codes(client.post("/api/estimate", json=b))
    b["levels"][1]["concentration_mg_l"] *= 5
    assert "atypical_estimate" in codes(client.post("/api/estimate", json=b))


@pytest.mark.req("REQ-043")
def test_weight_in_pounds_flags_bmi() -> None:
    b = body()
    b["patient"]["weight_kg"] = 180  # 82 kg entered as lb
    assert "input_check" in codes(client.post("/api/estimate", json=b))


@pytest.mark.req("REQ-043")
def test_dose_decimal_typo_flagged() -> None:
    b = body()
    b["doses"][2]["dose_mg"] = 125  # 1250 mistyped
    r = client.post("/api/estimate", json=b)
    w = [w for w in r.json()["warnings"] if w["code"] == "input_check"]
    assert len(w) == 1 and w[0]["field"] == "doses.2.dose_mg"


@pytest.mark.req("REQ-043")
def test_loading_dose_not_flagged_as_typo() -> None:
    b = body()
    b["doses"][0]["dose_mg"] = 3000  # load 3000 vs 1250 maintenance is < 4x; make maintenance small
    for d in b["doses"][1:]:
        d["dose_mg"] = 500  # ratio 6x vs load: exempt as loading dose
    assert "input_check" not in codes(client.post("/api/estimate", json=b))
    b["doses"][0], b["doses"][2] = b["doses"][2], b["doses"][0]  # order in request must not matter
    assert "input_check" not in codes(client.post("/api/estimate", json=b))


@pytest.mark.req("REQ-044")
def test_non_finite_engine_output_is_500_not_null(monkeypatch: pytest.MonkeyPatch) -> None:
    real = service.trapezoid
    monkeypatch.setattr(service, "trapezoid", lambda *a, **k: float(real(*a, **k)) * np.nan)
    r = client.post("/api/estimate", json=body())
    assert r.status_code == 500 and "null" not in r.text


@pytest.mark.req("REQ-043")
def test_typo_warning_uses_request_index_when_unsorted() -> None:
    b = body()
    b["doses"].reverse()
    b["doses"][1]["dose_mg"] = 125  # chronologically 4th of 5
    r = client.post("/api/estimate", json=b)
    w = [w for w in r.json()["warnings"] if w["code"] == "input_check"]
    assert len(w) == 1 and w[0]["field"] == "doses.1.dose_mg" and w[0]["message"].startswith("Dose 2 ")


@pytest.mark.req("REQ-046")
def test_near_duplicate_dose_flagged() -> None:
    from datetime import datetime, timedelta

    b = body()
    last = b["doses"][-1]
    t = datetime.fromisoformat(last["start_time"]) + timedelta(minutes=5)
    b["doses"].append({**last, "start_time": t.isoformat()})
    r = client.post("/api/estimate", json=b)
    w = [w for w in r.json()["warnings"] if w["code"] == "input_check" and w["severity"] == "critical"]
    assert len(w) == 1 and w[0]["field"] == f"doses.{len(b['doses']) - 1}.start_time"


@pytest.mark.req("REQ-044")
def test_degenerate_fit_withholds_recommendations() -> None:
    b = body()
    b["doses"] = b["doses"][:1]
    b["doses"][0]["dose_mg"] = 250
    b["levels"] = [{**b["levels"][0], "concentration_mg_l": 150}]
    t0 = b["doses"][0]["start_time"]
    from datetime import datetime, timedelta

    b["levels"][0]["time"] = (datetime.fromisoformat(t0) + timedelta(hours=4)).isoformat()
    r = client.post("/api/estimate", json=b)
    d = r.json()
    assert r.status_code == 200 and d["recommendations"] == []
    assert any(w["code"] == "numerical_issue" and w["severity"] == "critical" for w in d["warnings"])


@pytest.mark.req("REQ-047")
def test_unreachable_target_warned() -> None:
    b = body()
    b["options"] = {"mic_mg_l": 4}
    assert "target_unreachable" in codes(client.post("/api/estimate", json=b))
    assert "target_unreachable" not in codes(client.post("/api/estimate", json=body()))


@pytest.mark.req("REQ-002", "REQ-001")
@pytest.mark.parametrize("token", ["NaN", "Infinity", "-Infinity"])
def test_non_finite_json_is_422_with_disclaimer(token: str) -> None:
    import json

    raw = json.dumps(body()).replace('"weight_kg": 82', f'"weight_kg": {token}', 1)
    assert token in raw
    r = client.post("/api/estimate", content=raw, headers={"content-type": "application/json"})
    assert r.status_code == 422
    d = r.json()
    assert d["disclaimer"] == "Educational demo. Not for clinical use."
    assert any(e["loc"][-1] == "weight_kg" for e in d["detail"])


@pytest.mark.req("REQ-002")
def test_negative_seed_rejected() -> None:
    b = body()
    b["options"] = {"seed": -1}
    r = client.post("/api/estimate", json=b)
    assert r.status_code == 422 and r.json()["detail"][0]["loc"][-1] == "seed"


@pytest.mark.req("REQ-001")
def test_error_bodies_carry_disclaimer(monkeypatch: pytest.MonkeyPatch) -> None:
    b = body()
    b["doses"][0]["dose_mg"] = 1.5
    assert client.post("/api/estimate", json=b).json()["disclaimer"] == "Educational demo. Not for clinical use."
    monkeypatch.setattr("api.app.run_estimate", lambda _: 1 / 0)
    r = client.post("/api/estimate", json=body())
    assert r.status_code == 500 and r.json()["disclaimer"] == "Educational demo. Not for clinical use."


@pytest.mark.req("REQ-033", "REQ-027")
def test_model_info_flags_unverified_honestly() -> None:
    d = client.get("/api/model").json()
    assert "theta.V1" in d["unverified"]
    assert next(p for p in d["parameters"] if p["key"] == "V1")["verified"] is False
    assert d["iiv"] and all(r["verified"] is False for r in d["iiv"])  # omega2 conversion unverified


@pytest.mark.req("REQ-046")
def test_overlap_flagged_even_with_long_gap() -> None:
    from datetime import datetime, timedelta

    b = body()
    b["doses"] = b["doses"][:2]
    b["doses"][0]["infusion_duration_h"] = 24  # next dose 12 h later starts mid-infusion
    t = datetime.fromisoformat(b["doses"][0]["start_time"]) + timedelta(hours=12)
    b["doses"][1]["start_time"] = t.isoformat()
    b["levels"] = []
    r = client.post("/api/estimate", json=b)
    w = [w for w in r.json()["warnings"] if w["code"] == "input_check" and w["severity"] == "critical"]
    assert len(w) == 1 and "still infusing" in w[0]["message"]
