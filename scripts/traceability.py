#!/usr/bin/env python3
"""Build REQ -> test -> status matrix from SRS + JUnit reports. Exit 1 on any gap."""

from __future__ import annotations

import argparse
import re
import sys
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

EXPECTED_RUNNERS = ("pytest", "vitest", "playwright")
REQ_RE = re.compile(r"REQ-\d+")
BRACKET_RE = re.compile(r"\[([^\]]*)\]")


@dataclass
class TestCase:
    runner: str
    name: str
    status: str  # passed | failed | error | skipped
    reqs: set[str]


def parse_srs(path: Path) -> dict[str, str]:
    reqs: dict[str, str] = {}
    first_line: dict[str, int] = {}
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        if line.startswith("| REQ-"):
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            req_id = cells[0]
            if req_id in first_line:
                raise ValueError(
                    f"{path}:{number}: duplicate {req_id} (first defined on line {first_line[req_id]})"
                )
            first_line[req_id] = number
            reqs[req_id] = cells[1] if len(cells) > 1 else ""
    return reqs


def case_status(tc: ET.Element) -> str:
    for tag, status in (("failure", "failed"), ("error", "error"), ("skipped", "skipped")):
        if tc.find(tag) is not None:
            return status
    return "passed"


def case_reqs(tc: ET.Element) -> set[str]:
    ids: set[str] = set()
    for prop in tc.iter("property"):
        if prop.get("name") == "requirements":
            ids.update(REQ_RE.findall(prop.get("value", "")))
    for text in (tc.get("name", ""), tc.get("classname", "")):
        for inner in BRACKET_RE.findall(text):
            ids.update(REQ_RE.findall(inner))
    return ids


def parse_report(path: Path) -> list[TestCase]:
    runner = path.name.removesuffix("-junit.xml")
    cases = []
    for tc in ET.parse(path).getroot().iter("testcase"):
        cls, name = tc.get("classname", ""), tc.get("name", "")
        label = f"{cls}::{name}" if cls and cls not in name else name
        cases.append(TestCase(runner, label, case_status(tc), case_reqs(tc)))
    return cases


def md(text: str) -> str:
    return text.replace("|", "\\|").replace("\n", " ")


def short(text: str, n: int = 90) -> str:
    if len(text) <= n:
        return text
    cut = text[: n - 1].rstrip() + "…"
    return cut + "`" if cut.count("`") % 2 else cut  # close code span cut mid-way


def req_status(tests: list[TestCase]) -> str:
    if any(t.status in ("failed", "error") for t in tests):
        return "FAIL"
    if any(t.status == "passed" for t in tests):
        return "PASS"
    return "NOT COVERED"


def render(
    srs_path: Path,
    reports: list[Path],
    reqs: dict[str, str],
    by_req: dict[str, list[TestCase]],
    unknown: dict[str, list[TestCase]],
    missing: list[str],
) -> str:
    statuses = {r: req_status(by_req[r]) for r in reqs}
    covered = sum(s == "PASS" for s in statuses.values())
    gaps = [r for r, s in statuses.items() if s != "PASS"]
    pct = 100.0 * covered / len(reqs) if reqs else 0.0
    now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    out = [
        "# Traceability matrix",
        "",
        "Educational demo. Not for clinical use.",
        "",
        f"Generated: {now} by `scripts/traceability.py`",
        "",
        "Sources: " + ", ".join(f"`{p.as_posix()}`" for p in [srs_path, *reports]),
        "",
        "## Summary",
        "",
        f"- Requirements: {len(reqs)}",
        f"- Covered by >=1 passing test (no failures): {covered}",
        f"- Coverage: {pct:.1f}%",
        f"- Gaps: {', '.join(f'{r} ({statuses[r]})' for r in gaps) if gaps else 'none'}",
    ]
    if missing:
        out.append(f"- Missing runner reports: {', '.join(missing)}")
    if unknown:
        out.append(f"- Unknown REQ ids referenced by tests: {', '.join(sorted(unknown))}")
    out += ["", "## Matrix", "", "| REQ ID | Requirement | Tests | Status |", "|---|---|---|---|"]
    for r, text in reqs.items():
        tests = "<br>".join(md(f"{t.runner}: {t.name} ({t.status})") for t in by_req[r]) or "none"
        out.append(f"| {r} | {md(short(text))} | {tests} | {statuses[r]} |")
    if unknown:
        out += ["", "## Tests referencing unknown REQ ids", "", "| REQ ID | Tests |", "|---|---|"]
        for r in sorted(unknown):
            out.append(f"| {r} | " + "<br>".join(md(f"{t.runner}: {t.name}") for t in unknown[r]) + " |")
    return "\n".join(out) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--srs", type=Path, default=Path("docs/dhf/srs.md"))
    ap.add_argument("--reports-dir", type=Path, default=Path("reports"))
    ap.add_argument("--out", type=Path, default=Path("docs/dhf/traceability_matrix.md"))
    ap.add_argument(
        "--allow-missing-runner",
        action="append",
        default=[],
        metavar="NAME",
        help="suppress missing-report error for runner (gaps still fail)",
    )
    args = ap.parse_args(argv)

    try:
        reqs = parse_srs(args.srs)
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    if not reqs:
        print(f"error: no '| REQ-' rows in {args.srs}", file=sys.stderr)
        return 1
    reports = sorted(args.reports_dir.glob("*-junit.xml"))
    present = {p.name.removesuffix("-junit.xml") for p in reports}
    missing = [r for r in EXPECTED_RUNNERS if r not in present]

    by_req: dict[str, list[TestCase]] = {r: [] for r in reqs}
    unknown: dict[str, list[TestCase]] = {}
    for p in reports:
        for tc in parse_report(p):
            for r in sorted(tc.reqs):
                (by_req if r in reqs else unknown).setdefault(r, []).append(tc)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(render(args.srs, reports, reqs, by_req, unknown, missing), encoding="utf-8")

    statuses = {r: req_status(by_req[r]) for r in reqs}
    covered = sum(s == "PASS" for s in statuses.values())
    print(
        f"traceability: {covered}/{len(reqs)} requirements PASS ({100.0 * covered / len(reqs):.1f}%)"
        f" -> {args.out}"
    )
    errors = [f"{r}: {s}" for r, s in statuses.items() if s != "PASS"]
    errors += [f"unknown {r} referenced by {len(ts)} test(s)" for r, ts in sorted(unknown.items())]
    errors += [
        f"missing report {r}-junit.xml in {args.reports_dir}"
        for r in missing
        if r not in args.allow_missing_runner
    ]
    for e in errors:
        print(f"  {e}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
