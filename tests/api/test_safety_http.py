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
    b = body("hemodialysis")  # 2000 mg load then 1000 mg
    assert "input_check" not in codes(client.post("/api/estimate", json=b))


@pytest.mark.req("REQ-044")
def test_non_finite_engine_output_is_500_not_null(monkeypatch: pytest.MonkeyPatch) -> None:
    real = service.trapezoid
    monkeypatch.setattr(service, "trapezoid", lambda *a, **k: float(real(*a, **k)) * np.nan)
    r = client.post("/api/estimate", json=body())
    assert r.status_code == 500 and "null" not in r.text
