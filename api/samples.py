"""Synthetic sample patients (not real people). Educational demo. Not for clinical use.

Level values were simulated once with vancobayes.pk.conc_2cmt (typical parameters times modest etas
on CL/V1/V2: stable +0.15/-0.1/+0.1, aki -0.1/+0.1/0, hemodialysis +0.2/+0.1/-0.1; no residual noise)
and rounded to 0.1 mg/L; hardcoded so responses are deterministic.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

T0 = datetime(2026, 3, 2, 8, 0, tzinfo=UTC)


def at(h: float) -> str:
    """ISO time h hours after T0."""
    return (T0 + timedelta(hours=h)).isoformat().replace("+00:00", "Z")


def doses(mg: float, inf_h: float, hours: list[float]) -> list[dict[str, Any]]:
    return [{"start_time": at(h), "dose_mg": mg, "infusion_duration_h": inf_h} for h in hours]


SAMPLES: list[dict[str, Any]] = [
    {
        "id": "stable",
        "label": "Stable renal function (synthetic)",
        "description": "Synthetic 58 y male, 82 kg, SCr 0.9 mg/dL stable, 1250 mg q12h x5; "
        "trough before and peak 1 h after the 5th infusion.",
        "request": {
            "patient": {
                "age_years": 58, "sex": "male", "weight_kg": 82, "height_cm": 178,
                "scr_mg_dl": 0.9, "scr_measured_at": at(46), "on_hemodialysis": False,
            },
            "doses": doses(1250, 1.5, [0, 12, 24, 36, 48]),
            "levels": [
                {"time": at(47.5), "concentration_mg_l": 13.9},
                {"time": at(50.5), "concentration_mg_l": 27.3},
            ],
        },
    },
    {
        "id": "aki",
        "label": "Acute kidney injury (synthetic)",
        "description": "Synthetic 67 y female, 70 kg, SCr rose to 2.1 mg/dL on 1000 mg q12h started "
        "when renal function was normal; peak after the 4th dose and trough before the 5th are high.",
        "request": {
            "patient": {
                "age_years": 67, "sex": "female", "weight_kg": 70, "height_cm": 163,
                "scr_mg_dl": 2.1, "scr_measured_at": at(46), "on_hemodialysis": False,
            },
            "doses": doses(1000, 1, [0, 12, 24, 36, 48]),
            "levels": [
                {"time": at(38), "concentration_mg_l": 33.6},
                {"time": at(47.5), "concentration_mg_l": 26.3},
            ],
        },
    },
    {
        "id": "hemodialysis",
        "label": "Intermittent hemodialysis (synthetic)",
        "description": "Synthetic 61 y male, 95 kg, SCr 7.8 mg/dL on intermittent hemodialysis; "
        "2000 mg load then 1000 mg after each session; one pre-dialysis level.",
        "request": {
            "patient": {
                "age_years": 61, "sex": "male", "weight_kg": 95, "height_cm": 175,
                "scr_mg_dl": 7.8, "scr_measured_at": at(166), "on_hemodialysis": True,
            },
            "doses": [*doses(2000, 2, [0]), *doses(1000, 1, [52, 100])],
            "levels": [{"time": at(167.5), "concentration_mg_l": 17.9}],
        },
    },
]
