"""safety-threshold mutation probe: each mutant in fresh temp copy, engine+api suites must fail

usage: python scripts/mutation_probe.py [--only LABEL ...]
"""

from __future__ import annotations

import argparse
import concurrent.futures
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# only what tests/engine + tests/api import; no validation/, docs/, web/, .git
COPY = ["vancobayes", "api", "tests", "pyproject.toml"]
IGNORE = shutil.ignore_patterns("__pycache__", "*.pyc", ".pytest_cache", "node_modules")
CMD = [sys.executable, "-m", "pytest", "tests/engine", "tests/api", "-x", "-q", "-p", "no:cacheprovider"]
WORKERS = 4
TIMEOUT_S = 600

SVC, CRCL, SCH, REG = "vancobayes/service.py", "vancobayes/crcl.py", "api/schemas.py", "vancobayes/regimen.py"
MODEL = "vancobayes/model_goti2018.json"
APP = "api/app.py"

# (file, pattern, replacement, label); pattern must match exactly once
MUTATIONS: list[tuple[str, str, str, str]] = [
    # service.py warning thresholds: value shift + boundary operator
    (SVC, "STALE_SCR_BEFORE_H = 48.0", "STALE_SCR_BEFORE_H = 49.0", "stale_scr_before=49"),
    (SVC, "t_latest - t_scr > STALE_SCR_BEFORE_H", "t_latest - t_scr >= STALE_SCR_BEFORE_H", "stale_scr_before>="),
    (SVC, "STALE_SCR_AFTER_H = 24.0", "STALE_SCR_AFTER_H = 25.0", "stale_scr_after=25"),
    (SVC, "t_scr - t_latest > STALE_SCR_AFTER_H", "t_scr - t_latest >= STALE_SCR_AFTER_H", "stale_scr_after>="),
    (SVC, "EXTRAPOLATION_H = 96.0", "EXTRAPOLATION_H = 97.0", "extrapolation=97"),
    (SVC, "t_last_dose - t_last_level > EXTRAPOLATION_H", "t_last_dose - t_last_level >= EXTRAPOLATION_H",
     "extrapolation>="),
    (SVC, "POOR_FIT_IWRES = 3.0", "POOR_FIT_IWRES = 3.1", "poor_fit_iwres=3.1"),
    (SVC, "abs(r) > POOR_FIT_IWRES", "abs(r) >= POOR_FIT_IWRES", "poor_fit_iwres>="),
    (SVC, "abs(r) > POOR_FIT_IWRES", "r > POOR_FIT_IWRES", "poor_fit_no_abs"),
    (SVC, "HD_LOW_SCR = 2.0", "HD_LOW_SCR = 2.1", "hd_low_scr=2.1"),
    (SVC, "scr < HD_LOW_SCR", "scr <= HD_LOW_SCR", "hd_low_scr<="),
    (SVC, "NON_HD_HIGH_SCR = 6.0", "NON_HD_HIGH_SCR = 6.1", "non_hd_high_scr=6.1"),
    (SVC, "scr > NON_HD_HIGH_SCR", "scr >= NON_HD_HIGH_SCR", "non_hd_high_scr>="),
    (SVC, "LLOQ_MG_L = 2.0", "LLOQ_MG_L = 2.1", "lloq=2.1"),
    (SVC, "y < LLOQ_MG_L", "y <= LLOQ_MG_L", "lloq<="),
    (SVC, "ATYPICAL_ETA_SD = 2.5", "ATYPICAL_ETA_SD = 2.6", "atypical_eta_sd=2.6"),
    (SVC, "abs(zi) > ATYPICAL_ETA_SD", "abs(zi) >= ATYPICAL_ETA_SD", "atypical_eta_sd>="),
    (SVC, "BMI_RANGE = (15.0, 50.0)", "BMI_RANGE = (15.1, 50.0)", "bmi_low=15.1"),
    (SVC, "BMI_RANGE = (15.0, 50.0)", "BMI_RANGE = (15.0, 49.9)", "bmi_high=49.9"),
    (SVC, "BMI_RANGE[0] <= bmi <= BMI_RANGE[1]", "BMI_RANGE[0] < bmi <= BMI_RANGE[1]", "bmi_low<"),
    (SVC, "BMI_RANGE[0] <= bmi <= BMI_RANGE[1]", "BMI_RANGE[0] <= bmi < BMI_RANGE[1]", "bmi_high<"),
    (SVC, "DOSE_RATIO_CHECK = 4.0", "DOSE_RATIO_CHECK = 4.1", "dose_ratio=4.1"),
    (SVC, "DOSE_RATIO_CHECK = 4.0", "DOSE_RATIO_CHECK = 3.9", "dose_ratio=3.9"),
    (SVC, "d * DOSE_RATIO_CHECK < ref", "d * DOSE_RATIO_CHECK <= ref", "dose_ratio_low<="),
    (SVC, "d > ref * DOSE_RATIO_CHECK", "d >= ref * DOSE_RATIO_CHECK", "dose_ratio_high>="),
    (SVC, "skip = 1 if len(doses) > 2", "skip = 1 if len(doses) > 3", "loading_skip>3"),
    (SVC, "skip = 1 if len(doses) > 2", "skip = 1 if len(doses) >= 2", "loading_skip>=2"),
    (SVC, "MIN_DOSE_GAP_H = 4.0", "MIN_DOSE_GAP_H = 4.1", "min_dose_gap=4.1"),
    (SVC, "MIN_DOSE_GAP_H = 4.0", "MIN_DOSE_GAP_H = 3.9", "min_dose_gap=3.9"),
    (SVC, "gap < MIN_DOSE_GAP_H", "gap <= MIN_DOSE_GAP_H", "min_dose_gap<="),
    (SVC, "doses[i, 0] < doses[i - 1, 0] + doses[i - 1, 2]", "doses[i, 0] <= doses[i - 1, 0] + doses[i - 1, 2]",
     "overlap<="),
    (SVC, "TARGET_UNREACHABLE_PTA = 0.25", "TARGET_UNREACHABLE_PTA = 0.3", "unreachable_pta=0.3"),
    (SVC, "TARGET_UNREACHABLE_PTA = 0.25", "TARGET_UNREACHABLE_PTA = 0.2", "unreachable_pta=0.2"),
    (SVC, "< TARGET_UNREACHABLE_PTA:", "<= TARGET_UNREACHABLE_PTA:", "unreachable_pta<="),
    (SVC, 'not rng["min"] <= value <= rng["max"]', 'not rng["min"] < value <= rng["max"]', "population_min<"),
    (SVC, 'not rng["min"] <= value <= rng["max"]', 'not rng["min"] <= value < rng["max"]', "population_max<"),
    # crcl floor and cap
    (CRCL, "age >= SCR_FLOOR_AGE_YEARS", "age > SCR_FLOOR_AGE_YEARS", "scr_floor_age>"),
    (CRCL, "scr_mg_dl < SCR_FLOOR_MG_DL", "scr_mg_dl <= SCR_FLOOR_MG_DL", "scr_floor<="),
    (CRCL, "floored > cap", "floored >= cap", "crcl_cap_flag>="),
    (CRCL, "min(floored, cap)", "floored", "crcl_cap_removed"),
    (MODEL, '"scr_floor_age_years": 65', '"scr_floor_age_years": 66', "scr_floor_age=66"),
    (MODEL, '"scr_floor_mg_dl": 1.0', '"scr_floor_mg_dl": 1.1', "scr_floor=1.1"),
    (MODEL, '"crcl_cap_ml_min": 150', '"crcl_cap_ml_min": 151', "crcl_cap=151"),
    # schemas.py list sizes and field ranges, widened (unsafe direction)
    (SCH, "max_length=60", "max_length=61", "max_doses=61"),
    (SCH, "max_length=10", "max_length=11", "max_levels=11"),
    (SCH, "min_length=1", "min_length=0", "min_doses=0"),
    (SCH, 'rng("age_years", 18,', 'rng("age_years", 17,', "age_min=17"),
    (SCH, 'rng("age_years", 18, 100,', 'rng("age_years", 18, 101,', "age_max=101"),
    (SCH, 'rng("weight_kg", 30,', 'rng("weight_kg", 29,', "weight_min=29"),
    (SCH, 'rng("weight_kg", 30, 250,', 'rng("weight_kg", 30, 251,', "weight_max=251"),
    (SCH, 'rng("height_cm", 120,', 'rng("height_cm", 119,', "height_min=119"),
    (SCH, 'rng("height_cm", 120, 230,', 'rng("height_cm", 120, 231,', "height_max=231"),
    (SCH, 'rng("infusion_duration_h", 0.25,', 'rng("infusion_duration_h", 0.2,', "infusion_min=0.2"),
    (SCH, 'rng("infusion_duration_h", 0.25, 24,', 'rng("infusion_duration_h", 0.25, 25,', "infusion_max=25"),
    (SCH, '"mg/L", lo_excl=True', '"mg/L", lo_excl=False', "conc_zero_allowed"),
    (SCH, 'rng("concentration_mg_l", 0, 150,', 'rng("concentration_mg_l", 0, 151,', "conc_max=151"),
    (SCH, "if v < 100:", "if v < 99:", "dose_min=99"),
    (SCH, "if not v <= 4000:", "if not v <= 4001:", "dose_max=4001"),
    (SCH, "if v > 15:", "if v > 16:", "scr_max=16"),
    (SCH, "if not v >= 0.1:", "if not v >= 0.09:", "scr_min=0.09"),
    (SCH, 'rng("target_auc_low", 200,', 'rng("target_auc_low", 199,', "auc_low_min=199"),
    (SCH, 'rng("target_auc_low", 200, 800,', 'rng("target_auc_low", 200, 801,', "auc_low_max=801"),
    (SCH, 'rng("target_auc_high", 200,', 'rng("target_auc_high", 199,', "auc_high_min=199"),
    (SCH, 'rng("target_auc_high", 200, 1000,', 'rng("target_auc_high", 200, 1001,', "auc_high_max=1001"),
    (SCH, 'rng("mic_mg_l", 0.25,', 'rng("mic_mg_l", 0.2,', "mic_min=0.2"),
    (SCH, 'rng("mic_mg_l", 0.25, 4,', 'rng("mic_mg_l", 0.25, 5,', "mic_max=5"),
    (SCH, 'rng("n_samples", 200,', 'rng("n_samples", 199,', "n_samples_min=199"),
    (SCH, 'rng("n_samples", 200, 5000)', 'rng("n_samples", 200, 5001)', "n_samples_max=5001"),
    (SCH, 'rng("seed", 0,', 'rng("seed", -1,', "seed_min=-1"),
    (SCH, 'rng("seed", 0, 2**32 - 1)', 'rng("seed", 0, 2**32)', "seed_max=2**32"),
    (SCH, "o.target_auc_low >= o.target_auc_high", "o.target_auc_low > o.target_auc_high", "auc_order>"),
    # regimen practicality limits
    (REG, "daily > MAX_DAILY_MG", "daily >= MAX_DAILY_MG", "max_daily>="),
    # 4600 equivalent: grid daily doses jump 4500 -> 5000
    (REG, "MAX_DAILY_MG = 4500.0", "MAX_DAILY_MG = 5000.0", "max_daily=5000"),
    (REG, "daily > FLAG_DAILY_MG", "daily >= FLAG_DAILY_MG", "flag_daily>="),
    (REG, "FLAG_TROUGH_MG_L = 20.0", "FLAG_TROUGH_MG_L = 25.0", "flag_trough=25"),
    (REG, "crcl_model < Q48_MAX_CRCL", "crcl_model <= Q48_MAX_CRCL", "q48_crcl<="),
    (REG, "MAX_RESULTS = 12", "MAX_RESULTS = 13", "max_results=13"),
    (REG, 'min(rounded, float(g["max_mg"]))', "rounded", "loading_cap_removed"),
    # independent verifier survivors: severity, reference, index, interval, sort, body limit
    (SVC, '"target_unreachable", "warning"', '"target_unreachable", "info"', "unreachable_severity=info"),
    (SVC, "np.median(doses[skip:, 1])", "np.median(doses[:, 1])", "dose_ratio_ref_with_loading"),
    (SVC, 'f"doses.{idx[i]}.start_time"', 'f"doses.{i}.start_time"', "dose_gap_field_sorted_idx"),
    (SVC, "(doses[:, 0] < t) & (t < doses", "(doses[:, 0] <= t) & (t < doses", "during_infusion_start<="),
    (SVC, "(t < doses[:, 0] + doses[:, 2])", "(t <= doses[:, 0] + doses[:, 2])", "during_infusion_end<="),
    (SVC, "for msg in post.issues:", "for msg in ():", "numerical_issues_dropped"),
    (REG, "(-round(pta, 2), bool(flags),", "(-pta, bool(flags),", "sort_pta_unrounded"),
    (REG, "(-round(pta, 2), bool(flags),", "(-round(pta, 2), False,", "sort_flags_dropped"),
    (APP, "MAX_BODY_BYTES = 1_048_576", "MAX_BODY_BYTES = 1_048_577", "body_limit+1"),
    (APP, "MAX_BODY_BYTES = 1_048_576", "MAX_BODY_BYTES = 1_048_575", "body_limit-1"),
]


def check_patterns(muts: list[tuple[str, str, str, str]]) -> None:
    # fail fast against live repo (read only) before spawning anything
    bad = []
    for file, pat, rep, label in muts:
        n = (ROOT / file).read_text().count(pat)
        if n != 1 or pat == rep:
            bad.append(f"  {label}: pattern {pat!r} matched {n}x in {file}")
    if bad:
        sys.exit("mutation patterns broken:\n" + "\n".join(bad))


def run(mut: tuple[str, str, str, str] | None) -> tuple[str, str, float, str]:
    label = mut[3] if mut else "(baseline)"
    t0 = time.monotonic()
    with tempfile.TemporaryDirectory(prefix="vb-mut-") as tmp:
        dst = Path(tmp)
        for name in COPY:
            src = ROOT / name
            if src.is_dir():
                shutil.copytree(src, dst / name, ignore=IGNORE)
            else:
                shutil.copy2(src, dst / name)
        if mut:
            file, pat, rep, _ = mut
            path = dst / file
            text = path.read_text()
            if text.count(pat) != 1:  # repo may have changed since check_patterns
                raise RuntimeError(f"{label}: pattern {pat!r} matched {text.count(pat)}x in {file}")
            path.write_text(text.replace(pat, rep))
        env = {k: v for k, v in os.environ.items() if k != "PYTHONPATH"}
        # one blas thread per worker, no bytecode, temp copy first on path
        env.update(PYTHONPATH=tmp, PYTHONDONTWRITEBYTECODE="1", OMP_NUM_THREADS="1",
                   OPENBLAS_NUM_THREADS="1", MKL_NUM_THREADS="1")
        try:
            p = subprocess.run(CMD, cwd=tmp, env=env, capture_output=True, text=True, timeout=TIMEOUT_S,
                               check=False)
        except subprocess.TimeoutExpired:
            return label, "killed", time.monotonic() - t0, "timeout"
    out = p.stdout.splitlines()
    hit = next((ln for ln in out if ln.startswith("FAILED")), None)
    hit = hit or next((ln for ln in out if ln.startswith("ERROR tests")), out[-1] if out else "")
    status = "survived" if p.returncode == 0 else "killed"
    return label, status, time.monotonic() - t0, hit[:100]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--only", action="append", metavar="LABEL", help="run only this mutation (repeatable)")
    args = ap.parse_args()
    labels = [m[3] for m in MUTATIONS]
    assert len(set(labels)) == len(labels), "duplicate labels"
    muts = MUTATIONS
    if args.only:
        unknown = set(args.only) - set(labels)
        if unknown:
            sys.exit(f"unknown labels: {sorted(unknown)}")
        muts = [m for m in MUTATIONS if m[3] in args.only]
    check_patterns(muts)

    t0 = time.monotonic()
    with concurrent.futures.ThreadPoolExecutor(WORKERS) as pool:
        base = pool.submit(run, None)
        results = list(pool.map(run, muts))
    wall = time.monotonic() - t0

    _, b_status, b_secs, b_hit = base.result()
    if b_status != "survived":
        print(f"baseline failed in temp copy ({b_secs:.0f} s): {b_hit}", file=sys.stderr)
        return 2
    w = max(len(r[0]) for r in results)
    for label, status, secs, hit in results:
        print(f"{label:<{w}}  {status:<8}  {secs:5.1f}s  {hit if status == 'killed' else ''}")
    survivors = [r[0] for r in results if r[1] == "survived"]
    print(f"\n{len(results) - len(survivors)}/{len(results)} killed, {len(survivors)} survived, "
          f"wall {wall:.0f} s (baseline {b_secs:.0f} s)")
    if survivors:
        print("survivors: " + ", ".join(survivors))
    return 1 if survivors else 0


if __name__ == "__main__":
    sys.exit(main())
