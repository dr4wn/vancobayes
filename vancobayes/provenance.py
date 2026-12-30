"""Deterministic identifiers for an estimate and its calculation inputs."""

from __future__ import annotations

import hashlib
import json
import os
import re
from datetime import UTC, datetime
from functools import cache
from pathlib import Path
from typing import Any

from .model import MODEL_PATH
from .version import APP_VERSION

UNKNOWN_GIT_SHA = "unknown"
_FULL_GIT_SHA = re.compile(r"[0-9a-f]{40}")


def _valid_git_sha(value: str) -> str | None:
    value = value.strip().lower()
    return value if _FULL_GIT_SHA.fullmatch(value) else None


def _checkout_git_sha() -> str | None:
    """Read HEAD without invoking git; absent in packaged and Pyodide builds."""
    git_dir = MODEL_PATH.parent.parent / ".git"
    try:
        if git_dir.is_file():
            target = git_dir.read_text(encoding="utf-8").strip()
            if not target.startswith("gitdir: "):
                return None
            path = Path(target.removeprefix("gitdir: "))
            git_dir = path if path.is_absolute() else (git_dir.parent / path).resolve()
        head = (git_dir / "HEAD").read_text(encoding="utf-8").strip()
        direct = _valid_git_sha(head)
        if direct:
            return direct
        if not head.startswith("ref: "):
            return None
        ref = head.removeprefix("ref: ")
        # Linked worktrees keep HEAD private but share branch refs and packed-refs.
        commondir = git_dir / "commondir"
        if commondir.is_file():
            git_dir = git_dir / commondir.read_text(encoding="utf-8").rstrip("\r\n")
        loose = git_dir / ref
        if loose.is_file():
            return _valid_git_sha(loose.read_text(encoding="utf-8"))
        packed = git_dir / "packed-refs"
        if packed.is_file():
            for line in packed.read_text(encoding="utf-8").splitlines():
                if line and not line.startswith(("#", "^")):
                    sha, name = line.split(" ", 1)
                    if name == ref:
                        return _valid_git_sha(sha)
    except (OSError, ValueError):
        return None
    return None


@cache
def build_git_sha() -> str:
    """Full build commit, or an explicit sentinel when revision metadata was not supplied."""
    configured = os.environ.get("VANCOBAYES_GIT_SHA", "")
    return _valid_git_sha(configured) or _checkout_git_sha() or UNKNOWN_GIT_SHA


@cache
def model_sha256() -> str:
    # Universal-newline reading makes a Git text checkout hash identically on LF and CRLF platforms.
    with MODEL_PATH.open("r", encoding="utf-8", newline=None) as model_file:
        canonical = model_file.read().encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def _json_default(value: Any) -> str:
    if isinstance(value, datetime):
        normalized = value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)
        return normalized.isoformat()
    raise TypeError(f"cannot hash request value of type {type(value).__name__}")


def request_sha256(request: dict[str, Any]) -> str:
    """SHA-256 of compact, key-sorted JSON for the validated, normalized request."""
    canonical = json.dumps(
        request,
        allow_nan=False,
        default=_json_default,
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def estimate_provenance(request: dict[str, Any], seed: int) -> dict[str, str | int]:
    return {
        "app_version": APP_VERSION,
        "git_sha": build_git_sha(),
        "model_sha256": model_sha256(),
        "request_sha256": request_sha256(request),
        "seed": seed,
    }
