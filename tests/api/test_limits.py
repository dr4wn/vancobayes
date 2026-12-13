import copy
import json
import os
import subprocess
import sys
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.app import DISCLAIMER, MAX_BODY_BYTES, app
from api.samples import SAMPLES, at
from vancobayes.pk import Params, conc_2cmt, conc_2cmt_grid

client = TestClient(app, raise_server_exceptions=False)
STABLE = SAMPLES[0]["request"]


def assert_too_large(r: Any) -> None:
    assert r.status_code == 413
    assert r.json() == {"detail": "Request body too large (max 1 MB)", "disclaimer": DISCLAIMER}


@pytest.mark.req("REQ-048")
def test_content_length_over_limit_413() -> None:
    r = client.post("/api/estimate", content=b"x" * (MAX_BODY_BYTES + 1),
                    headers={"Content-Type": "application/json"})
    assert_too_large(r)


@pytest.mark.req("REQ-048")
def test_chunked_body_over_limit_413() -> None:
    def chunks() -> Iterator[bytes]:
        for _ in range(17):
            yield b" " * 65536  # 17 x 64 KiB > 1 MiB

    r = client.post("/api/estimate", content=chunks(), headers={"Content-Type": "application/json"})
    assert "content-length" not in {k.lower() for k in r.request.headers}
    assert_too_large(r)


@pytest.mark.req("REQ-048")
def test_body_just_under_limit_passes_intact() -> None:
    raw = json.dumps(STABLE).encode()
    raw += b" " * (MAX_BODY_BYTES - len(raw))  # exactly at limit, still valid json
    r = client.post("/api/estimate", content=raw, headers={"Content-Type": "application/json"})
    assert r.status_code == 200, r.text


@pytest.mark.req("REQ-001")
@pytest.mark.parametrize(("method", "path", "kwargs", "status"), [
    ("get", "/api/estimate", {}, 405),
    ("post", "/api/health", {}, 405),
    # undecodable body: fastapi's own 400, not a validation error
    ("post", "/api/estimate", {"content": b"\x1f\x8b\x08\x00", "headers": {"Content-Type": "application/json",
                                                                         "Content-Encoding": "gzip"}}, 400),
])
def test_framework_errors_carry_disclaimer(method: str, path: str, kwargs: dict[str, Any], status: int) -> None:
    r = client.request(method, path, **kwargs)
    assert r.status_code == status
    assert r.json()["disclaimer"] == DISCLAIMER


def worst_case() -> dict[str, Any]:
    b = copy.deepcopy(STABLE)
    # 60 doses all early, levels late: every dose touches whole curve grid
    b["doses"] = [{"start_time": at(4 * i), "dose_mg": 1000, "infusion_duration_h": 1} for i in range(60)]
    b["levels"] = [{"time": at(240 + 30 * i), "concentration_mg_l": 5.0 + i} for i in range(10)]
    b["patient"]["scr_measured_at"] = at(230)
    b["options"] = {"n_samples": 5000, "seed": 7}
    return b


def worst_case_cpu() -> float:
    assert client.post("/api/estimate", json=STABLE).status_code == 200  # warm caches
    t = time.process_time()
    r = client.post("/api/estimate", json=worst_case())
    cpu = time.process_time() - t
    assert r.status_code == 200, r.text
    return cpu


@pytest.mark.req("REQ-049")
def test_worst_case_cpu_under_2s() -> None:
    # fresh single-thread process: req is single core, idle blas threads would inflate process_time
    env = {**os.environ, "OMP_NUM_THREADS": "1", "OPENBLAS_NUM_THREADS": "1", "MKL_NUM_THREADS": "1",
           "PYTHONPATH": str(Path(__file__).parents[2])}
    cpu = float(subprocess.run([sys.executable, __file__], env=env, capture_output=True, text=True,
                               check=True).stdout)
    print(f"worst case cpu {cpu:.2f} s")
    assert cpu <= 2.0


@pytest.mark.req("REQ-049")
def test_grid_stepping_matches_superposition() -> None:
    rng = np.random.default_rng(4)
    for _ in range(20):
        n = int(rng.integers(1, 61))
        starts = np.cumsum(np.r_[0.0, rng.uniform(0.3, 30.0, n - 1)])  # overlaps included
        doses = np.column_stack([starts, rng.uniform(250, 3000, n), rng.uniform(0.25, 24.0, n)])
        t = np.sort(rng.uniform(-5.0, starts[-1] + 80.0, 300))
        p = Params(rng.uniform(0.3, 10, (50, 1)), rng.uniform(15, 150, (50, 1)), 6.5, rng.uniform(15, 120, (50, 1)))
        ref = conc_2cmt(t, doses, *p)
        np.testing.assert_allclose(conc_2cmt_grid(t, doses, *p), ref, rtol=1e-9, atol=1e-12 * ref.max())


if __name__ == "__main__":
    print(worst_case_cpu())
