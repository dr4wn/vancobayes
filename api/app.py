"""FastAPI service implementing api/openapi.yaml. Educational demo. Not for clinical use."""

import json
import logging
from functools import cache
from importlib.resources import files
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from api.samples import SAMPLES
from api.schemas import EstimateRequest, cross_field_errors
from vancobayes.service import run_estimate

DISCLAIMER = "Educational demo. Not for clinical use."
VERSION = "0.1.0"
OPENAPI_YAML = Path(__file__).with_name("openapi.yaml")

log = logging.getLogger("vancobayes.api")

app = FastAPI(title="VancoBayes API", version=VERSION, description=DISCLAIMER)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:4173"],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@cache
def model_info() -> dict[str, Any]:
    m = json.loads(files("vancobayes").joinpath("model_goti2018.json").read_text())
    return {
        **{k: m.get(k) for k in ("id", "name", "citation", "doi", "pmid", "structure")},
        "parameters": [
            {"key": k, **{f: t[f] for f in ("value", "unit", "description", "source", "verified")}}
            for k, t in m["theta"].items()
        ],
        # omega holds notes beside per-parameter dicts; Q has no IIV (null)
        "iiv": [
            {"parameter": k, **{f: o[f] for f in ("cv_percent", "omega2_log", "source", "verified")}}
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


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "version": VERSION, "disclaimer": DISCLAIMER}


@app.get("/api/model")
def get_model() -> dict[str, Any]:
    return model_info()


@app.get("/api/samples")
def list_samples() -> list[dict[str, Any]]:
    return SAMPLES


@app.get("/api/openapi.yaml", include_in_schema=False)
def openapi_yaml() -> FileResponse:
    return FileResponse(OPENAPI_YAML, media_type="application/yaml")


# sync def: fastapi runs it in threadpool, engine is cpu-bound
@app.post("/api/estimate")
def estimate(req: EstimateRequest) -> dict[str, Any]:
    if errs := cross_field_errors(req):
        raise RequestValidationError(errs)
    try:
        return run_estimate(req.model_dump())
    except Exception:
        log.exception("estimate failed")
        raise HTTPException(500, "Internal error while computing the estimate") from None
