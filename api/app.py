"""FastAPI service implementing api/openapi.yaml. Educational demo. Not for clinical use."""

import json
import logging
from functools import cache
from importlib.resources import files
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from api import auth, contact
from api.samples import SAMPLES
from api.schemas import EstimateRequest, cross_field_errors
from vancobayes.service import run_estimate

DISCLAIMER = "Educational demo. Not for clinical use."
VERSION = "0.1.0"
OPENAPI_YAML = Path(__file__).with_name("openapi.yaml")
MAX_BODY_BYTES = 1_048_576  # same 1 MB as nginx client_max_body_size

log = logging.getLogger("vancobayes.api")


class BodyLimit:
    """413 for bodies over MAX_BODY_BYTES: declared content-length up front, else counted while buffering.

    Buffers the body (at most 1 MB) before the app runs, so chunked uploads are capped too.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        too_large = JSONResponse(
            {"detail": "Request body too large (max 1 MB)", "disclaimer": DISCLAIMER}, status_code=413)
        length = dict(scope["headers"]).get(b"content-length", b"")
        if length.isdigit() and int(length) > MAX_BODY_BYTES:
            await too_large(scope, receive, send)
            return
        chunks: list[bytes] = []
        size, more = 0, True
        while more:
            msg = await receive()
            if msg["type"] != "http.request":
                return  # client disconnected
            chunks.append(msg.get("body", b""))
            size += len(chunks[-1])
            if size > MAX_BODY_BYTES:
                await too_large(scope, receive, send)
                return
            more = msg.get("more_body", False)
        replayed = False

        async def replay() -> Message:
            nonlocal replayed
            if replayed:
                return await receive()
            replayed = True
            return {"type": "http.request", "body": b"".join(chunks), "more_body": False}

        await self.app(scope, replay, send)


class NoStore:
    """Cache-Control: no-store on account and contact responses, errors and 413s included (REQ-063)."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not scope["path"].startswith(("/api/auth/", "/api/contact")):
            await self.app(scope, receive, send)
            return

        async def send_no_store(msg: Message) -> None:
            if msg["type"] == "http.response.start":
                msg["headers"] = [(k, v) for k, v in msg.get("headers", []) if k.lower() != b"cache-control"]
                msg["headers"].append((b"cache-control", b"no-store"))
            await send(msg)

        await self.app(scope, receive, send_no_store)


# no cors middleware: browsers reach the api same-origin only (nginx, vite dev/preview proxy)
# redirect_slashes off: /api/auth/login/ is a 404, not a 307 around the handler and nginx's strict zone
app = FastAPI(title="VancoBayes API", version=VERSION, description=DISCLAIMER, redirect_slashes=False)
app.add_middleware(BodyLimit)
app.add_middleware(NoStore)  # outermost: also marks 413s from BodyLimit
app.include_router(auth.router)
app.include_router(contact.router)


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


@app.exception_handler(RequestValidationError)
def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    # drop echoed input/ctx: may hold nan/inf (not json-serializable) and is noise for clients
    detail = [{k: e[k] for k in ("loc", "msg", "type") if k in e} for e in exc.errors()]
    return JSONResponse({"detail": detail, "disclaimer": DISCLAIMER}, status_code=422)


# starlette base: also catches router 404/405 and fastapi's 400 body-parse error
@app.exception_handler(StarletteHTTPException)
def http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
    return JSONResponse({"detail": exc.detail, "disclaimer": DISCLAIMER}, status_code=exc.status_code,
                        headers=exc.headers)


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
