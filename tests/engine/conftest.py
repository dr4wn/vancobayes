import copy
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

T0 = datetime(2024, 1, 1, 8, 0, tzinfo=UTC)

# 50 y male, normal renal function, 1250 mg q12h x4, peak and trough after dose 4
BASE: dict[str, Any] = {
    "patient": {
        "age_years": 50, "sex": "male", "weight_kg": 80, "height_cm": 178, "scr_mg_dl": 1.0,
        "scr_measured_at": T0 + timedelta(hours=22), "on_hemodialysis": False,
    },
    "doses": [{"start_time": T0 + timedelta(hours=12 * i), "dose_mg": 1250, "infusion_duration_h": 1.5}
              for i in range(4)],
    "levels": [
        {"time": T0 + timedelta(hours=38.5), "concentration_mg_l": 30.0},
        {"time": T0 + timedelta(hours=47.5), "concentration_mg_l": 14.0},
    ],
}


def at(hours: float) -> datetime:
    return T0 + timedelta(hours=hours)


@pytest.fixture
def base_request() -> dict[str, Any]:
    return copy.deepcopy(BASE)
