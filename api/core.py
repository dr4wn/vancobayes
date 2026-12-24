"""FastAPI-free parts of the API, shared by api/app.py and the in-browser demo (web/src/api/pyodide.worker.ts).

Educational demo. Not for clinical use.
"""

import json
import logging
from functools import cache
from importlib.resources import files
from typing import Any

from pydantic import ValidationError

from api.samples import SAMPLES
from api.schemas import EstimateRequest, cross_field_errors
from vancobayes.service import run_estimate

DISCLAIMER = "Educational demo. Not for clinical use."
MAX_BODY_BYTES = 1_048_576  # same 1 MB as nginx client_max_body_size

log = logging.getLogger("vancobayes.api")


@cache
def model_info() -> dict[str, Any]:
    m = json.loads(files("vancobayes").joinpath("model_goti2018.json").read_text())
    return {
        **{k: m.get(k) for k in ("id", "name", "citation", "doi", "pmid", "structure")},
        "parameters": [
            {"key": k, **{f: t[f] for f in ("value", "unit", "description", "verified")},
             "source": t["source"] + (f" Conflict: {t['conflict_note']}" if t.get("conflict_note") else "")}
            for k, t in m["theta"].items()
        ],
        # omega holds notes beside per-parameter dicts; Q has no IIV (null)
        "iiv": [
            # omega2_log conversion convention itself is unverified
            {"parameter": k, **{f: o[f] for f in ("cv_percent", "omega2_log", "source")},
             "verified": bool(o["verified"] and m["omega"].get("omega2_log_verified", True))}
            for k, o in m["omega"].items()
            if isinstance(o, dict)
        ],
        "residual": m["residual"],
        "covariate_model": m["covariate_model"],
        "studied_population": m["studied_population"],
        "targets": m["targets"],
        "unverified": m["unverified"],
        "disclaimer": DISCLAIMER,
        "verification_caveat": m.get("verification_caveat"),
    }


def handle(path: str, body: str = "") -> tuple[int, str]:
    """Static demo stand-in for GET /api/model, GET /api/samples and POST /api/estimate.

    Same validation, status codes and json bodies as api/app.py; tests/api/test_api.py checks parity.
    """

    def reply(status: int, obj: Any) -> tuple[int, str]:
        return status, json.dumps(obj, allow_nan=False)

    def error(status: int, detail: Any) -> tuple[int, str]:
        return reply(status, {"detail": detail, "disclaimer": DISCLAIMER})

    if path == "/api/model":
        return reply(200, model_info())
    if path == "/api/samples":
        return reply(200, SAMPLES)
    if path != "/api/estimate":
        return error(404, "Not Found")
    if len(body.encode()) > MAX_BODY_BYTES:
        return error(413, "Request body too large (max 1 MB)")
    # python-mode validation of the parsed body with from_attributes, as fastapi does
    try:
        req = EstimateRequest.model_validate(json.loads(body), from_attributes=True)
    except ValidationError as exc:
        return error(422, [{"loc": ["body", *e["loc"]], "msg": e["msg"], "type": e["type"]} for e in exc.errors()])
    if errs := cross_field_errors(req):
        return error(422, [{**e, "loc": list(e["loc"])} for e in errs])
    try:
        return reply(200, run_estimate(req.model_dump(exclude_none=True)))
    except Exception:
        log.exception("estimate failed")
        return error(500, "Internal error while computing the estimate")
