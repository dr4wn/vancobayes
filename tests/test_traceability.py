"""Tooling tests for scripts/traceability.py (no req markers: verifies tooling, not product)."""

import importlib.util
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("traceability", ROOT / "scripts" / "traceability.py")
assert _spec and _spec.loader
trace = importlib.util.module_from_spec(_spec)
sys.modules["traceability"] = trace
_spec.loader.exec_module(trace)

SRS = """# SRS
| ID | Requirement | Verification |
|---|---|---|
| REQ-001 | Banner shown. | T |
| REQ-002 | Inputs validated. | T |
"""

PYTEST_OK = """<testsuites><testsuite name="pytest">
<testcase classname="tests.test_api" name="test_banner">
<properties><property name="requirements" value="REQ-001"/></properties></testcase>
</testsuite></testsuites>"""

VITEST_OK = """<testsuites><testsuite name="vitest">
<testcase classname="src/App.test.tsx" name="validates inputs [REQ-002]"/>
</testsuite></testsuites>"""

EMPTY = '<testsuites><testsuite name="x"/></testsuites>'


def run(
    tmp_path: Path, reports: dict[str, str], srs: str = SRS, extra: list[str] | None = None
) -> tuple[int, str]:
    (tmp_path / "srs.md").write_text(srs)
    rdir = tmp_path / "reports"
    rdir.mkdir()
    for runner, xml in reports.items():
        (rdir / f"{runner}-junit.xml").write_text(xml)
    out = tmp_path / "matrix.md"
    code = trace.main(
        ["--srs", str(tmp_path / "srs.md"), "--reports-dir", str(rdir), "--out", str(out)] + (extra or [])
    )
    return code, out.read_text()


def test_property_and_title_tagging_all_pass(tmp_path: Path) -> None:
    code, md = run(tmp_path, {"pytest": PYTEST_OK, "vitest": VITEST_OK, "playwright": EMPTY})
    assert code == 0
    assert "| REQ-001 | Banner shown. | pytest: tests.test_api::test_banner (passed) | PASS |" in md
    assert "vitest: src/App.test.tsx::validates inputs [REQ-002] (passed)" in md
    assert "Coverage: 100.0%" in md
    assert "Educational demo. Not for clinical use." in md


def test_duplicate_requirement_stops_before_writing_matrix(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    srs = tmp_path / "srs.md"
    srs.write_text(SRS + "| REQ-001 | Another requirement. | T |\n")
    (tmp_path / "pytest-junit.xml").write_text(PYTEST_OK)
    (tmp_path / "vitest-junit.xml").write_text(VITEST_OK)
    (tmp_path / "playwright-junit.xml").write_text(EMPTY)
    out = tmp_path / "matrix.md"
    code = trace.main(["--srs", str(srs), "--reports-dir", str(tmp_path), "--out", str(out)])
    assert code == 1
    assert f"{srs}:6: duplicate REQ-001 (first defined on line 4)" in capsys.readouterr().err
    assert not out.exists()


def test_failed_test_makes_fail(tmp_path: Path) -> None:
    failing = VITEST_OK.replace("/>\n</testsuite>", "><failure message='x'/></testcase>\n</testsuite>")
    code, md = run(tmp_path, {"pytest": PYTEST_OK, "vitest": failing, "playwright": EMPTY})
    assert code == 1
    assert "(failed) | FAIL |" in md


def test_uncovered_requirement_exits_1(tmp_path: Path) -> None:
    code, md = run(tmp_path, {"pytest": PYTEST_OK, "vitest": EMPTY, "playwright": EMPTY})
    assert code == 1
    assert "| REQ-002 | Inputs validated. | none | NOT COVERED |" in md
    assert "Gaps: REQ-002 (NOT COVERED)" in md


def test_unknown_req_id_exits_1(tmp_path: Path) -> None:
    pw = '<testsuites><testsuite><testcase classname="e2e" name="ghost [REQ-999]"/></testsuite></testsuites>'
    code, md = run(tmp_path, {"pytest": PYTEST_OK, "vitest": VITEST_OK, "playwright": pw})
    assert code == 1
    assert "Unknown REQ ids referenced by tests: REQ-999" in md


def test_missing_runner_report(tmp_path: Path) -> None:
    reports = {"pytest": PYTEST_OK, "vitest": VITEST_OK}
    assert run(tmp_path, reports)[0] == 1
    other = tmp_path / "b"
    other.mkdir()
    assert run(other, reports, extra=["--allow-missing-runner", "playwright"])[0] == 0
