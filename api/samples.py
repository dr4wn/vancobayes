"""Synthetic sample patients (not real people). Educational demo. Not for clinical use.

The original three cases were simulated once with vancobayes.pk.conc_2cmt (typical parameters times modest etas
on CL/V1/V2: stable +0.15/-0.1/+0.1, aki -0.1/+0.1/0, hemodialysis +0.2/+0.1/-0.1; no residual noise)
and rounded to 0.1 mg/L; hardcoded so responses are deterministic.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

from vancobayes.crcl import cockcroft_gault
from vancobayes.model import load_model, typical_params
from vancobayes.pk import conc_2cmt

T0 = datetime(2026, 3, 2, 8, 0, tzinfo=UTC)


def at(h: float) -> str:
    """ISO time h hours after T0."""
    return (T0 + timedelta(hours=h)).isoformat().replace("+00:00", "Z")


def doses(mg: float, inf_h: float, hours: list[float]) -> list[dict[str, Any]]:
    return [{"start_time": at(h), "dose_mg": mg, "infusion_duration_h": inf_h} for h in hours]


def simulated_case(
    case_id: str, label: str, description: str, *,
    age: int, sex: str, weight: float, height: float, scr: float,
    mg: int, duration: float, starts: list[float], draws: list[float],
) -> dict[str, Any]:
    """Generate noiseless observations at typical parameters with the default weight basis."""
    crcl = cockcroft_gault(age, sex, weight, height, scr)
    params = typical_params(load_model(), crcl["crcl_model_ml_min"], weight, False)
    values = conc_2cmt(draws, [(h, mg, duration) for h in starts], *params)
    return {
        "id": case_id,
        "label": f"{label} (synthetic)",
        "description": description,
        "request": {
            "patient": {
                "age_years": age, "sex": sex, "weight_kg": weight, "height_cm": height,
                "scr_mg_dl": scr, "scr_measured_at": at(starts[-1]), "on_hemodialysis": False,
            },
            "doses": doses(mg, duration, starts),
            "levels": [
                {"time": at(h), "concentration_mg_l": round(float(value), 1)}
                for h, value in zip(draws, values, strict=True)
            ],
        },
    }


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
    simulated_case(
        "obesity", "Obesity", "Compare actual and adjusted weight in the CrCl calculation for a 125 kg adult.",
        age=49, sex="male", weight=125, height=178, scr=1.3,
        mg=1500, duration=2, starts=[0, 12, 24, 36], draws=[39, 47.5],
    ),
    simulated_case(
        "low-scr", "Older adult with low SCr", "See how the model handles SCr of 0.6 mg/dL at age 80.",
        age=80, sex="female", weight=60, height=160, scr=0.6,
        mg=1000, duration=1, starts=[0, 24, 48], draws=[50, 71.5],
    ),
    simulated_case(
        "augmented", "Augmented renal clearance", "Explore the CrCl cap and low exposure on 750 mg every 12 hours.",
        age=30, sex="male", weight=85, height=183, scr=0.65,
        mg=750, duration=1, starts=[0, 12, 24, 36], draws=[38, 47.5],
    ),
    simulated_case(
        "ckd", "Chronic kidney disease", "Compare two pre-dose levels as once-daily doses accumulate.",
        age=70, sex="male", weight=74, height=172, scr=3,
        mg=1000, duration=1, starts=[0, 24, 48, 72], draws=[23.5, 71.5],
    ),
    simulated_case(
        "prior", "No measured levels", "Same history as the stable case. Compare the population estimate before levels.",
        age=58, sex="male", weight=82, height=178, scr=0.9,
        mg=1250, duration=1.5, starts=[0, 12, 24, 36, 48], draws=[],
    ),
    simulated_case(
        "delayed", "Delayed dose", "Dose four was six hours late. Explore the 18-hour gap in the forecast.",
        age=46, sex="female", weight=73, height=165, scr=0.85,
        mg=1000, duration=1, starts=[0, 12, 24, 42, 54], draws=[41.5, 56],
    ),
    simulated_case(
        "paired", "Peak and trough", "Compare two-level and Bayesian estimates near steady state after eight doses.",
        age=52, sex="male", weight=80, height=180, scr=0.9,
        mg=1250, duration=1.5, starts=[0, 12, 24, 36, 48, 60, 72, 84], draws=[86.5, 95.5],
    ),
]
