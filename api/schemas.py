"""Request models mirroring api/openapi.yaml. Educational demo. Not for clinical use."""

import re
import unicodedata
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StrictBool
from pydantic_core import PydanticCustomError


def _range_error(name: str, v: float, lo: float, hi: float, unit: str, lo_excl: bool = False) -> None:
    lower = f"greater than {lo:g}" if lo_excl else f"at least {lo:g}"
    raise PydanticCustomError(
        "value_out_of_range", f"{name} must be {lower} and at most {hi:g}{unit} (got {v:g})"
    )


def rng(name: str, lo: float, hi: float, unit: str = "", lo_excl: bool = False) -> AfterValidator:
    def check(v: float) -> float:
        # negated so NaN fails too
        if not ((lo < v if lo_excl else lo <= v) and v <= hi):
            _range_error(name, v, lo, hi, unit and f" {unit}", lo_excl)
        return v

    return AfterValidator(check)


Num = Annotated[float, Field(strict=True)]
Int = Annotated[int, Field(strict=True)]


def _check_dose(v: float) -> float:
    if v < 100:
        raise PydanticCustomError(
            "dose_units",
            f"dose_mg={v:g} is below 100 mg; doses must be entered in milligrams and this looks like grams "
            f"({v:g} g = {v * 1000:g} mg). Allowed range 100-4000 mg",
        )
    if not v <= 4000:
        _range_error("dose_mg", v, 100, 4000, " mg")
    return v


def _check_scr(v: float) -> float:
    if v > 15:
        raise PydanticCustomError(
            "scr_units",
            f"scr_mg_dl={v:g} is above 15 mg/dL; {v:g} looks like umol/L, divide by 88.4 "
            f"({v / 88.4:.2f} mg/dL). Allowed range 0.1-15 mg/dL",
        )
    if not v >= 0.1:
        _range_error("scr_mg_dl", v, 0.1, 15, " mg/dL")
    return v


def _as_utc(d: datetime) -> datetime:
    # naive datetimes are taken as UTC
    return d.replace(tzinfo=UTC) if d.tzinfo is None else d.astimezone(UTC)


Timestamp = Annotated[datetime, AfterValidator(_as_utc)]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Patient(_Strict):
    age_years: Annotated[Num, rng("age_years", 18, 100, "years")]
    sex: Literal["male", "female"]
    weight_kg: Annotated[Num, rng("weight_kg", 30, 250, "kg")]
    height_cm: Annotated[Num, rng("height_cm", 120, 230, "cm")]
    scr_mg_dl: Annotated[Num, AfterValidator(_check_scr)]
    scr_measured_at: Timestamp
    on_hemodialysis: StrictBool


class Dose(_Strict):
    start_time: Timestamp
    dose_mg: Annotated[Num, AfterValidator(_check_dose)]
    infusion_duration_h: Annotated[Num, rng("infusion_duration_h", 0.25, 24, "h")]


class Level(_Strict):
    time: Timestamp
    concentration_mg_l: Annotated[Num, rng("concentration_mg_l", 0, 150, "mg/L", lo_excl=True)]


class ProposedRegimen(_Strict):
    dose_mg: Annotated[Num, AfterValidator(_check_dose)]
    first_dose_time: Timestamp
    interval_h: Annotated[Num, rng("interval_h", 4, 48, "h")]
    infusion_duration_h: Annotated[Num, rng("infusion_duration_h", 0.25, 24, "h")]
    number_of_doses: Annotated[Int, rng("number_of_doses", 1, 60)]


class ForecastRequest(_Strict):
    start_time: Timestamp
    proposed_regimen: ProposedRegimen


class EstimateOptions(_Strict):
    include_v1_sensitivity: StrictBool = False
    crcl_weight_basis: Literal["actual", "ideal", "adjusted"] = "actual"
    target_auc_low: Annotated[Num, rng("target_auc_low", 200, 800, "mg*h/L")] = 400.0
    target_auc_high: Annotated[Num, rng("target_auc_high", 200, 1000, "mg*h/L")] = 600.0
    mic_mg_l: Annotated[Num, rng("mic_mg_l", 0.25, 4, "mg/L")] = 1.0
    n_samples: Annotated[Int, rng("n_samples", 200, 5000)] = 1000
    seed: Annotated[Int, rng("seed", 0, 2**32 - 1)] = 20240101


class EstimateRequest(_Strict):
    patient: Patient
    doses: list[Dose] = Field(min_length=1, max_length=60)
    levels: list[Level] = Field(default_factory=list, max_length=10)
    options: EstimateOptions = Field(default_factory=EstimateOptions)
    forecast: ForecastRequest | None = None


def cross_field_errors(req: EstimateRequest) -> list[dict[str, Any]]:
    """Checks spanning several fields, as FastAPI-style error dicts with precise loc."""
    errs: list[dict[str, Any]] = []

    def err(loc: tuple[str | int, ...], msg: str, type_: str) -> None:
        errs.append({"loc": ("body", *loc), "msg": msg, "type": type_})

    seen: dict[datetime, int] = {}
    for i, d in enumerate(req.doses):
        if d.start_time in seen:
            err(("doses", i, "start_time"),
                f"doses[{i}].start_time duplicates doses[{seen[d.start_time]}].start_time "
                f"({d.start_time.isoformat()})", "duplicate_dose_time")
        seen.setdefault(d.start_time, i)

    first = min(d.start_time for d in req.doses)
    for i, lv in enumerate(req.levels):
        if lv.time < first:
            err(("levels", i, "time"),
                f"levels[{i}].time ({lv.time.isoformat()}) is before the first dose start "
                f"({first.isoformat()})", "level_before_first_dose")

    o = req.options
    if o.target_auc_low >= o.target_auc_high:
        err(("options", "target_auc_low"),
            f"target_auc_low ({o.target_auc_low:g}) must be less than target_auc_high "
            f"({o.target_auc_high:g}) mg*h/L", "target_range_order")
    if req.forecast is not None:
        f = req.forecast
        latest_dose_end = max(
            d.start_time + timedelta(hours=d.infusion_duration_h) for d in req.doses
        )
        latest_known = max(
            latest_dose_end,
            req.patient.scr_measured_at,
            *(lv.time for lv in req.levels),
        )
        if f.start_time < latest_known:
            err(("forecast", "start_time"),
                f"forecast.start_time ({f.start_time.isoformat()}) must be at or after the latest recorded "
                f"dose end, level or SCr time ({latest_known.isoformat()})", "forecast_before_history_end")
        p = f.proposed_regimen
        if p.first_dose_time < f.start_time:
            err(("forecast", "proposed_regimen", "first_dose_time"),
                f"forecast.proposed_regimen.first_dose_time ({p.first_dose_time.isoformat()}) must be at or "
                f"after forecast.start_time ({f.start_time.isoformat()})", "proposed_dose_before_forecast")
        if p.infusion_duration_h > p.interval_h:
            err(("forecast", "proposed_regimen", "infusion_duration_h"),
                f"infusion_duration_h ({p.infusion_duration_h:g}) must not exceed interval_h "
                f"({p.interval_h:g})", "proposed_infusion_overlap")
    return errs


# contact form (REQ-053)

# whatwg <input type=email> grammar plus required dot in domain; ascii only
_EMAIL_RE = re.compile(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
                       r"(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+")


def _email(v: str) -> str:
    v = v.strip().lower()
    if len(v) > 254 or not _EMAIL_RE.fullmatch(v):
        raise PydanticCustomError("email", "Enter a valid email address (at most 254 characters)")
    return v


def _text(multiline: bool, min_len: int = 0) -> AfterValidator:
    allowed = "\n\r\t" if multiline else ""

    def check(v: str) -> str:
        # control and format chars (incl. bidi overrides) have no place in names or messages
        if any(unicodedata.category(c)[0] == "C" and c not in allowed for c in v):
            raise PydanticCustomError("control_characters", "Must not contain control characters")
        v = v.strip()
        if len(v) < min_len:
            raise PydanticCustomError("too_short", f"Must be at least {min_len} characters")
        return v

    return AfterValidator(check)


Email = Annotated[str, Field(max_length=320), AfterValidator(_email)]


class ContactIn(_Strict):
    name: Annotated[str, Field(max_length=120), _text(False, 1)]
    email: Email
    message: Annotated[str, Field(max_length=5000), _text(True, 10)]
    website: Annotated[str, Field(max_length=200)] = ""
