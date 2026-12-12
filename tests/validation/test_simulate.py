"""Virtual patient simulator (REQ-038) and simulation-estimation report artefacts (REQ-039)."""

import csv
import re
from collections import Counter
from dataclasses import replace
from pathlib import Path

import numpy as np
import pytest

from validation.simulate import LLOQ_MG_L, add_residual_error, observe, simulate_population
from vancobayes.model import load_model, omega2, residual
from vancobayes.pk import conc_2cmt

ROOT = Path(__file__).resolve().parents[2]
REPORT = ROOT / "validation" / "report.md"
RESULTS = ROOT / "validation" / "results.csv"
MAIN = ("prior only", "1 level (trough)", "2 levels (peak + trough)")
MAIN_IDS = ("a_prior", "b_1level", "c_2levels")


def _fingerprint(seed: int) -> np.ndarray:
    pats = simulate_population(50, seed)
    return np.concatenate([np.r_[p.age, p.weight_kg, p.scr_mg_dl, p.eta, p.doses.ravel(), p.t_peak, p.t_trough,
                                 p.z.ravel()] for p in pats])


@pytest.mark.req("REQ-038")
def test_simulator_reproducible_with_seed() -> None:
    np.testing.assert_array_equal(_fingerprint(7), _fingerprint(7))
    assert not np.array_equal(_fingerprint(7), _fingerprint(8))


@pytest.mark.req("REQ-038")
def test_individual_cl_distribution_matches_omega() -> None:
    pats = simulate_population(4000, 11)
    log_ratio = np.array([np.log(p.true.CL / p.typical.CL) for p in pats])
    sd_model = np.sqrt(omega2(load_model())[0])
    se = log_ratio.std(ddof=1) / np.sqrt(len(log_ratio))
    assert abs(log_ratio.mean()) < 3 * se
    assert abs(log_ratio.std(ddof=1) / sd_model - 1) < 0.10


@pytest.mark.req("REQ-038")
def test_residual_error_variance_matches_model() -> None:
    model = load_model()
    prop, add = residual(model)
    conc = 20.0
    z = np.random.default_rng(3).standard_normal((200_000, 2))
    err = add_residual_error(np.full(len(z), conc), z, model) - conc
    expected = (prop * conc) ** 2 + add**2
    assert abs(err.mean()) < 4 * np.sqrt(expected / len(z))
    assert abs(err.var(ddof=1) / expected - 1) < 0.02


@pytest.mark.req("REQ-038")
def test_observations_below_lloq_dropped() -> None:
    p = replace(simulate_population(1, 5)[0], z=np.zeros((2, 2)))  # noise-free
    times = np.array([p.t_trough, 1e4])  # 1e4 h: concentration ~0
    y = observe(p, times)
    assert np.isnan(y[1])
    assert y[0] == pytest.approx(conc_2cmt(p.t_trough, p.doses, *p.true)) and y[0] >= LLOQ_MG_L


def _main_table() -> tuple[list[str], dict[str, list[str]]]:
    text = REPORT.read_text(encoding="utf-8")
    section = text.split("## Main results", 1)[1].split("\n#", 1)[0]
    lines = [ln for ln in section.splitlines() if ln.startswith("|")]
    split = [[c.strip() for c in ln.strip("|").split("|")] for ln in lines]
    return split[0], {r[0]: r for r in split[2:]}


@pytest.mark.req("REQ-039")
def test_report_states_n_and_main_metrics() -> None:
    assert REPORT.exists(), "run python -m validation.run_study"
    text = REPORT.read_text(encoding="utf-8")
    assert "Educational demo. Not for clinical use." in text
    n = int(re.search(r"N = (\d+) virtual patients", text).group(1))  # type: ignore[union-attr]
    assert n >= 1000
    head, rows = _main_table()
    i_n = head.index("N")
    i_mpe = next(i for i, h in enumerate(head) if h.startswith("MPE"))
    i_rmse = next(i for i, h in enumerate(head) if h.startswith("RMSE"))
    num = r"-?\d+(\.\d+)?"
    for sc in MAIN:
        assert sc in rows, f"missing main-table row {sc!r}"
        assert int(rows[sc][i_n]) >= 1000
        assert re.fullmatch(rf"{num} \[{num}, {num}\]", rows[sc][i_mpe])
        assert re.fullmatch(rf"{num} \[{num}, {num}\]", rows[sc][i_rmse])
        assert float(rows[sc][i_rmse].split()[0]) > 0


@pytest.mark.req("REQ-039")
def test_results_csv_has_1000_patients_per_main_scenario() -> None:
    assert RESULTS.exists(), "run python -m validation.run_study"
    with RESULTS.open(newline="") as fh:
        counts = Counter(r["scenario"] for r in csv.DictReader(fh))
    for sc in MAIN_IDS:
        assert counts[sc] >= 1000
