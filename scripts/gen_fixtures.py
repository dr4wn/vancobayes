#!/usr/bin/env python3
"""regenerate web/src/__fixtures__ from live api via in-process TestClient; --check diffs only, exit 1 on drift"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))  # run from anywhere without install
# A real commit cannot be embedded in a fixture committed by that same commit.
os.environ["VANCOBAYES_GIT_SHA"] = "0" * 40

from fastapi.testclient import TestClient

from api.app import app

OUT = ROOT / "web" / "src" / "__fixtures__"
SEED = 20240101  # pinned so engine default changes don't shift fixtures silently
REL_TOL = 1e-6


def generate() -> dict[str, Any]:
    c = TestClient(app)

    def get(path: str, body: Any = None) -> Any:
        r = c.post(path, json=body) if body is not None else c.get(path)
        r.raise_for_status()
        return r.json()

    samples = get("/api/samples")
    out = {"model.json": get("/api/model"), "samples.json": samples}
    for s in samples:
        req = {**s["request"], "options": {**s["request"].get("options", {}), "seed": SEED}}
        out[f"estimate_{s['id']}.json"] = get("/api/estimate", req)
    return out


def dump(obj: Any) -> str:
    return json.dumps(obj, indent=2, sort_keys=True, ensure_ascii=False) + "\n"


def diffs(a: Any, b: Any, path: str = "$") -> list[str]:
    """structural diff, numbers within REL_TOL (blas may differ across machines)"""
    # ponytail: assumes map optimizer lands on same point everywhere; widen REL_TOL if ci flakes
    num = (int, float)
    if isinstance(a, num) and isinstance(b, num) and not isinstance(a, bool) and not isinstance(b, bool):
        return [] if math.isclose(a, b, rel_tol=REL_TOL, abs_tol=1e-12) else [f"{path}: {a} != {b}"]
    if type(a) is not type(b):
        return [f"{path}: type {type(a).__name__} != {type(b).__name__}"]
    if isinstance(a, dict):
        out = [f"{path}.{k}: only in {'committed' if k in a else 'live'}" for k in sorted(a.keys() ^ b.keys())]
        return out + [d for k in sorted(a.keys() & b.keys()) for d in diffs(a[k], b[k], f"{path}.{k}")]
    if isinstance(a, list):
        if len(a) != len(b):
            return [f"{path}: length {len(a)} != {len(b)}"]
        return [d for i, (x, y) in enumerate(zip(a, b, strict=True)) for d in diffs(x, y, f"{path}[{i}]")]
    return [] if a == b else [f"{path}: {a!r} != {b!r}"]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--check", action="store_true", help="compare committed fixtures, write nothing")
    args = ap.parse_args()
    live = generate()
    if not args.check:
        OUT.mkdir(parents=True, exist_ok=True)
        for name, obj in live.items():
            (OUT / name).write_text(dump(obj), encoding="utf-8")
            print(f"wrote {(OUT / name).relative_to(ROOT)}")
        return 0
    bad = 0
    for name, obj in live.items():
        f = OUT / name
        d = diffs(json.loads(f.read_text(encoding="utf-8")), obj) if f.exists() else ["missing"]
        if d:
            bad += 1
            print(f"{name}: {len(d)} difference(s)", *(f"  {x}" for x in d[:10]), sep="\n")
    if bad:
        print("fixtures stale; run: python scripts/gen_fixtures.py", file=sys.stderr)
    for fixture in sorted(OUT.glob("estimate_*.json")):
        if fixture.is_file() and fixture.name not in live:
            print(f"{fixture.name}: no matching live sample; review before removing")
            bad += 1
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
