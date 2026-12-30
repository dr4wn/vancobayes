from __future__ import annotations

import hashlib
import tomllib
from copy import deepcopy
from datetime import timedelta, timezone
from pathlib import Path

import pytest

from api.schemas import EstimateRequest
from vancobayes import provenance
from vancobayes.model import MODEL_PATH
from vancobayes.provenance import build_git_sha, model_sha256, request_sha256
from vancobayes.version import APP_VERSION


@pytest.mark.req("REQ-069")
def test_version_and_model_hash_identify_exact_inputs() -> None:
    root = Path(__file__).parents[2]
    project = tomllib.loads((root / "pyproject.toml").read_text(encoding="utf-8"))
    assert APP_VERSION == project["project"]["version"]
    canonical = MODEL_PATH.read_bytes().replace(b"\r\n", b"\n")
    assert model_sha256() == hashlib.sha256(canonical).hexdigest()


@pytest.mark.req("REQ-069")
def test_model_hash_is_stable_across_lf_and_crlf(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    model_path = tmp_path / "model.json"
    monkeypatch.setattr(provenance, "MODEL_PATH", model_path)
    model_path.write_bytes(b'{\n  "value": 1\n}\n')
    provenance.model_sha256.cache_clear()
    lf_hash = provenance.model_sha256()
    model_path.write_bytes(b'{\r\n  "value": 1\r\n}\r\n')
    provenance.model_sha256.cache_clear()
    assert provenance.model_sha256() == lf_hash
    provenance.model_sha256.cache_clear()


@pytest.mark.req("REQ-069")
def test_build_sha_prefers_valid_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    sha = "a" * 40
    monkeypatch.setenv("VANCOBAYES_GIT_SHA", sha.upper())
    build_git_sha.cache_clear()
    assert build_git_sha() == sha
    build_git_sha.cache_clear()


@pytest.mark.req("REQ-069")
@pytest.mark.parametrize("loose", [False, True])
def test_linked_worktree_uses_shared_refs(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, loose: bool
) -> None:
    common = tmp_path / "repo.git"
    private = common / "worktrees" / "feature"
    private.mkdir(parents=True)
    monkeypatch.setattr(provenance, "MODEL_PATH", tmp_path / "pkg" / "model.json")
    (tmp_path / ".git").write_text("gitdir: repo.git/worktrees/feature\n")
    (private / "commondir").write_text("../..\n")
    (private / "HEAD").write_text("ref: refs/heads/feature\n")
    (common / "HEAD").write_text("ref: refs/heads/main\n")
    (common / "packed-refs").write_text(f"{'a' * 40} refs/heads/main\n{'b' * 40} refs/heads/feature\n")
    if loose:
        (common / "refs/heads").mkdir(parents=True)
        (common / "refs/heads/feature").write_text("c" * 40)

    assert provenance._checkout_git_sha() == ("c" if loose else "b") * 40


@pytest.mark.req("REQ-069")
def test_request_hash_uses_normalized_defaults_and_utc(base_request: dict) -> None:
    implicit = EstimateRequest.model_validate(base_request).model_dump()
    explicit = deepcopy(base_request)
    explicit["options"] = {
        "include_v1_sensitivity": False,
        "crcl_weight_basis": "actual",
        "target_auc_low": 400.0,
        "target_auc_high": 600.0,
        "mic_mg_l": 1.0,
        "n_samples": 1000,
        "seed": 20240101,
    }
    offset = timezone(-timedelta(hours=5))
    explicit["patient"]["scr_measured_at"] = explicit["patient"]["scr_measured_at"].astimezone(offset)
    for dose in explicit["doses"]:
        dose["start_time"] = dose["start_time"].astimezone(offset)
    for level in explicit["levels"]:
        level["time"] = level["time"].astimezone(offset)
    normalized = EstimateRequest.model_validate(explicit).model_dump()

    assert request_sha256(implicit) == request_sha256(normalized)
    assert request_sha256(dict(reversed(list(implicit.items())))) == request_sha256(implicit)
    normalized["options"]["seed"] += 1
    assert request_sha256(normalized) != request_sha256(implicit)
