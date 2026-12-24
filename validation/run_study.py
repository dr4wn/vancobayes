"""Simulation-estimation study of VancoBayes AUC24 estimation; writes results.csv, figures/, report.md.

Educational demo. Not for clinical use.

Usage: python -m validation.run_study [--n 2000] [--workers 4]
"""

from __future__ import annotations

import argparse
import multiprocessing as mp
import os
import platform
import time
from copy import deepcopy
from pathlib import Path
from typing import Any

# one BLAS thread per worker: 4 procs x N threads ran ~4x slower
for _var in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(_var, "1")

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from validation.simulate import LLOQ_MG_L, N_MAINT, VirtualPatient, observe, simulate_population
from vancobayes.estimation import estimate, individual
from vancobayes.model import load_model, omega2, residual, typical_params
from vancobayes.pk import conc_2cmt

OUT = Path(__file__).resolve().parent
TARGET = (400.0, 600.0)
TIME_ERROR_H = 1.0
IS_DRAWS = 20000
IS_SCENARIOS = ("b_1level", "c_2levels")

SCENARIOS = {
    "a_prior": "prior only",
    "b_1level": "1 level (trough)",
    "c_2levels": "2 levels (peak + trough)",
    "d_time_plus60": "2 levels, drawn 60 min later than recorded",
    "d_time_minus60": "2 levels, drawn 60 min earlier than recorded",
    "e_dial_flipped": "2 levels, HD entered as non-HD (HD only)",
    "f_v1_55_9": "2 levels, simulated V1 55.9 L; estimated V1 58.4 L",
}
MAIN = ("a_prior", "b_1level", "c_2levels")
V1_MISSPEC = "f_v1_55_9"
SUBGROUPS = {
    "HD": lambda d: d["hd"],
    "non-HD": lambda d: ~d["hd"],
    "CrCl < 30": lambda d: d["crcl_model"] < 30,
    "CrCl 30-60": lambda d: (d["crcl_model"] >= 30) & (d["crcl_model"] <= 60),
    "CrCl > 60": lambda d: d["crcl_model"] > 60,
}
COLORS = {"a_prior": "#257de0", "b_1level": "#f47230", "c_2levels": "#00b894"}
STRESS_COLOR = "#8a8a8a"
INK, INK2 = "#191919", "#666666"


def _levels(times: np.ndarray, y: np.ndarray) -> np.ndarray:
    keep = ~np.isnan(y)
    return np.column_stack([times[keep], y[keep]])


def exact_posterior_auc(
    p: VirtualPatient, levels: np.ndarray, cov: dict[str, Any], rng: np.random.Generator
) -> tuple[np.ndarray, float]:
    """Reference AUC24 p05/p50/p95 of exact posterior by importance sampling (prior proposal); ESS."""
    model = load_model()
    prop, add = residual(model)
    typ = typical_params(model, **cov)
    eta = rng.normal(0.0, np.sqrt(omega2(model)), (IS_DRAWS, 3))
    ind = individual(typ, eta)
    f = conc_2cmt(levels[:, 0], p.doses, ind.CL[:, None], ind.V1[:, None], ind.Q, ind.V2[:, None])
    var = (prop * f) ** 2 + add**2
    ll = -0.5 * np.sum((levels[:, 1] - f) ** 2 / var + np.log(var), axis=1)
    w = np.exp(ll - ll.max())
    w /= w.sum()
    auc = p.daily_dose / ind.CL
    order = np.argsort(auc)
    q = auc[order][np.searchsorted(np.cumsum(w[order]), [0.05, 0.5, 0.95])]
    return q, float(1.0 / np.sum(w**2))


def run_patient(args: tuple[VirtualPatient, VirtualPatient, int, int]) -> list[dict[str, Any]]:
    """All scenarios for one virtual patient."""
    p, v1_truth, n_samples, seed = args
    model = load_model()
    baseline_v1 = float(model["theta"]["V1"]["value"])
    alternative_v1 = float(model["theta"]["V1"]["alternative_value"])
    rec = np.array([p.t_peak, p.t_trough])
    y = observe(p, rec, model)
    two = _levels(rec, y)
    v1_two = _levels(rec, observe(v1_truth, rec, model))
    cases: dict[str, tuple[np.ndarray, dict[str, Any], VirtualPatient, float]] = {
        "a_prior": (np.empty((0, 2)), p.covariates, p, baseline_v1),
        "b_1level": (_levels(rec[1:], y[1:]), p.covariates, p, baseline_v1),
        "c_2levels": (two, p.covariates, p, baseline_v1),
        # true draw shifted, recorded time unchanged, same residual draws
        "d_time_plus60": (_levels(rec, observe(p, rec + TIME_ERROR_H, model)), p.covariates, p, baseline_v1),
        "d_time_minus60": (_levels(rec, observe(p, rec - TIME_ERROR_H, model)), p.covariates, p, baseline_v1),
        V1_MISSPEC: (v1_two, p.covariates, v1_truth, alternative_v1),
    }
    if p.dialysis:
        cases["e_dial_flipped"] = (two, {**p.covariates, "dialysis": False}, p, baseline_v1)

    rows = []
    for name, (levels, cov, truth, simulated_v1) in cases.items():
        post = estimate(model, cov, p.doses, levels, n_samples=n_samples, seed=seed + p.pid)
        cl = post.samples[:, 0]
        auc = truth.daily_dose / cl
        cl_q = np.percentile(cl, [5, 50, 95])
        auc_q = np.percentile(auc, [5, 50, 95])
        is_q, ess = np.full(3, np.nan), np.nan
        if name in IS_SCENARIOS and len(levels):
            is_q, ess = exact_posterior_auc(truth, levels, cov, np.random.default_rng(seed + p.pid + 10**6))
        rows.append({
            "pid": p.pid, "scenario": name, "hd": p.dialysis, "age": p.age, "sex": p.sex,
            "weight_kg": p.weight_kg, "scr_mg_dl": p.scr_mg_dl, "crcl_model": p.crcl_model,
            "maint_dose_mg": p.maint_dose, "tau_h": p.tau, "daily_dose_mg": truth.daily_dose,
            "sim_population_v1_l": simulated_v1, "est_population_v1_l": baseline_v1,
            "n_levels": len(levels), "cl_true": float(truth.true.CL), "auc_true": truth.auc24_true,
            "cl_med": cl_q[1], "cl_map": float(post.map_params.CL), "cl_p05": cl_q[0], "cl_p95": cl_q[2],
            "auc_med": auc_q[1], "auc_map": truth.daily_dose / float(post.map_params.CL),
            "auc_p05": auc_q[0], "auc_p95": auc_q[2],
            "auc_is_med": is_q[1], "auc_is_p05": is_q[0], "auc_is_p95": is_q[2], "is_ess": ess,
        })
    return rows


def _boot_ci(pe: np.ndarray, rng: np.random.Generator, reps: int) -> tuple[tuple[float, float], ...]:
    idx = rng.integers(0, len(pe), (reps, len(pe)))
    b = pe[idx]
    mpe = np.percentile(b.mean(axis=1), [2.5, 97.5])
    rmse = np.percentile(np.sqrt((b**2).mean(axis=1)), [2.5, 97.5])
    return (float(mpe[0]), float(mpe[1])), (float(rmse[0]), float(rmse[1]))


def metrics(d: pd.DataFrame, par: str, est: str, reps: int, seed: int, iv: str = "") -> dict[str, Any]:
    """Prediction error metrics of column {par}_{est} vs {par}_true (par: auc | cl).

    Interval columns {iv}_p05, {iv}_med, {iv}_p95; iv defaults to par.
    """
    iv = iv or par
    true = d[f"{par}_true"].to_numpy()
    pred = d[f"{par}_{est}"].to_numpy()
    pe = (pred - true) / true * 100.0
    mpe_ci, rmse_ci = _boot_ci(pe, np.random.default_rng(seed), reps)
    lo, hi = TARGET
    in_true = (d["auc_true"] >= lo) & (d["auc_true"] <= hi)
    in_pred = (d[f"auc_{est}"] >= lo) & (d[f"auc_{est}"] <= hi)
    return {
        "n": len(d),
        "mpe": float(pe.mean()), "mpe_ci": mpe_ci,
        "gmb": float((np.exp(np.mean(np.log(pred / true))) - 1) * 100),
        "rmse": float(np.sqrt((pe**2).mean())), "rmse_ci": rmse_ci,
        "mdape": float(np.median(np.abs(pe))),
        "w15": float((np.abs(pe) <= 15).mean() * 100), "w20": float((np.abs(pe) <= 20).mean() * 100),
        "cov90": float(((true >= d[f"{iv}_p05"]) & (true <= d[f"{iv}_p95"])).mean() * 100),
        "class_acc": float((in_true == in_pred).mean() * 100),
        "rel_width": float(np.median((d[f"{iv}_p95"] - d[f"{iv}_p05"]) / d[f"{iv}_med"]) * 100),
    }


def _row(label: str, m: dict[str, Any], cols: tuple[str, ...]) -> str:
    fmt = {
        "n": lambda: f"{m['n']}",
        "mpe": lambda: f"{m['mpe']:.1f} [{m['mpe_ci'][0]:.1f}, {m['mpe_ci'][1]:.1f}]",
        "rmse": lambda: f"{m['rmse']:.1f} [{m['rmse_ci'][0]:.1f}, {m['rmse_ci'][1]:.1f}]",
        "mdape": lambda: f"{m['mdape']:.1f}",
        "gmb": lambda: f"{m['gmb']:.1f}",
        "w15": lambda: f"{m['w15']:.1f}",
        "w20": lambda: f"{m['w20']:.1f}",
        "cov90": lambda: f"{m['cov90']:.1f}",
        "class_acc": lambda: f"{m['class_acc']:.1f}",
        "rel_width": lambda: f"{m['rel_width']:.0f}",
    }
    return "| " + " | ".join([label] + [fmt[c]() for c in cols]) + " |"


HEAD = {
    "n": "N", "mpe": "MPE % [95% CI]", "rmse": "RMSE % [95% CI]", "mdape": "median APE %",
    "gmb": "GM ratio bias %",
    "w15": "within ±15% (%)", "w20": "within ±20% (%)", "cov90": "90% PI coverage (%)",
    "class_acc": "target classification accuracy (%)", "rel_width": "median 90% PI width (% of median)",
}
MAIN_COLS = ("n", "mpe", "rmse", "mdape", "w15", "w20", "cov90", "class_acc", "gmb")
CL_COLS = ("n", "mpe", "rmse", "mdape", "w15", "w20", "cov90", "gmb")
SUB_COLS = ("n", "mpe", "rmse", "mdape", "w20", "cov90", "gmb")


def table(rows: list[tuple[str, dict[str, Any]]], cols: tuple[str, ...], first: str = "scenario") -> str:
    head = "| " + " | ".join([first] + [HEAD[c] for c in cols]) + " |"
    sep = "|" + "---|" * (len(cols) + 1)
    return "\n".join([head, sep] + [_row(lbl, m, cols) for lbl, m in rows])


# figures


def _style() -> None:
    plt.rcParams.update({
        "figure.dpi": 150, "savefig.dpi": 150, "font.size": 9, "axes.edgecolor": INK2,
        "axes.labelcolor": INK, "xtick.color": INK2, "ytick.color": INK2, "axes.spines.top": False,
        "axes.spines.right": False, "axes.grid": True, "grid.color": "#e6e6e6", "grid.linewidth": 0.6,
        "axes.titlesize": 9, "axes.titlecolor": INK, "legend.frameon": False,
    })


def fig_scatter(df: pd.DataFrame, path: Path) -> None:
    fig, axes = plt.subplots(1, 3, figsize=(10, 3.6), sharex=True, sharey=True)
    lims = (df["auc_true"].min() * 0.8, df["auc_true"].max() * 1.25)
    x = np.geomspace(*lims, 50)
    for ax, sc in zip(axes, MAIN, strict=True):
        d = df[df.scenario == sc]
        ax.scatter(d.auc_true, d.auc_med, s=6, alpha=0.35, color=COLORS[sc], linewidths=0)
        ax.plot(x, x, color=INK, lw=1)
        for f in (0.8, 1.2):
            ax.plot(x, x * f, color=INK2, lw=0.8, ls="--")
        ax.axvspan(*TARGET, color="#f2f2f2", zorder=0)
        ax.set(xscale="log", yscale="log", xlim=lims, ylim=lims, title=SCENARIOS[sc],
               xlabel="true AUC24 (mg·h/L)")
    axes[0].set_ylabel("estimated AUC24, posterior median (mg·h/L)")
    fig.suptitle("Estimated vs true steady-state AUC24 (solid: identity, dashed: ±20%, band: true 400-600)",
                 fontsize=9, color=INK)
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def _box(ax: Any, data: list[np.ndarray], labels: list[str], colors: list[str], ylabel: str) -> None:
    bp = ax.boxplot(data, tick_labels=labels, showfliers=False, whis=(5, 95), patch_artist=True,
                    medianprops={"color": INK, "lw": 1.2}, widths=0.55)
    for patch, c in zip(bp["boxes"], colors, strict=True):
        patch.set(facecolor=c, alpha=0.55, edgecolor=INK2)
    ax.set_ylabel(ylabel)


def _pe(d: pd.DataFrame) -> np.ndarray:
    return ((d.auc_med - d.auc_true) / d.auc_true * 100).to_numpy()


def fig_pe(df: pd.DataFrame, path: Path) -> None:
    fig, ax = plt.subplots(figsize=(5.5, 3.6))
    _box(ax, [_pe(df[df.scenario == s]) for s in MAIN], [SCENARIOS[s] for s in MAIN],
         [COLORS[s] for s in MAIN], "AUC24 percent error (%)")
    ax.axhline(0, color=INK, lw=0.8)
    ax.set_title("Percent error of posterior-median AUC24 (box: IQR, whiskers: 5th-95th pct)")
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def fig_width(df: pd.DataFrame, path: Path) -> None:
    fig, ax = plt.subplots(figsize=(5.5, 3.6))
    w = [((d.auc_p95 - d.auc_p05) / d.auc_med * 100).to_numpy() for d in (df[df.scenario == s] for s in MAIN)]
    _box(ax, w, [SCENARIOS[s] for s in MAIN], [COLORS[s] for s in MAIN], "90% interval width (% of median)")
    ax.set_title("Shrinkage of AUC24 90% posterior interval with sampling")
    ax.set_ylim(bottom=0)
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def fig_stress(df: pd.DataFrame, path: Path) -> None:
    fig, (a1, a2) = plt.subplots(1, 2, figsize=(9, 3.6), gridspec_kw={"width_ratios": [3, 2]})
    sc = ["c_2levels", "d_time_minus60", "d_time_plus60"]
    _box(a1, [_pe(df[df.scenario == s]) for s in sc], ["recorded = true", "drawn 60 min early", "drawn 60 min late"],
         [COLORS["c_2levels"], STRESS_COLOR, STRESS_COLOR], "AUC24 percent error (%)")
    a1.set_title("Sample time error (2 levels, all patients)")
    hd = df[df.hd]
    _box(a2, [_pe(hd[hd.scenario == s]) for s in ("c_2levels", "e_dial_flipped")],
         ["HD entered", "HD entered as non-HD"], [COLORS["c_2levels"], STRESS_COLOR], "")
    a2.set_title("Dialysis status error (2 levels, HD patients)")
    for ax in (a1, a2):
        ax.axhline(0, color=INK, lw=0.8)
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


# report


def build_report(df: pd.DataFrame, cfg: dict[str, Any]) -> str:
    reps, bseed = cfg["boot"], cfg["seed"] + 1
    model = load_model()
    om2 = omega2(model)
    prop, add = residual(model)
    baseline_v1 = float(model["theta"]["V1"]["value"])
    alternative_v1 = float(model["theta"]["V1"]["alternative_value"])
    base = df[df.scenario == "a_prior"]
    n = base.pid.nunique()
    hd_n = int(base.hd.sum())
    auc = base.auc_true
    lo, hi = TARGET

    def m(d: pd.DataFrame, par: str = "auc", est: str = "med") -> dict[str, Any]:
        return metrics(d, par, est, reps, bseed)

    def sc(s: str, d: pd.DataFrame = df) -> pd.DataFrame:
        return d[d.scenario == s]

    lloq_b = int((sc("b_1level").n_levels < 1).sum())
    lloq_c = int((sc("c_2levels").n_levels < 2).sum())
    lloq_v1 = int((sc(V1_MISSPEC).n_levels < 2).sum())
    q = base[["age", "weight_kg", "crcl_model"]].quantile([0.0, 0.5, 1.0])
    taus = base.tau_h.value_counts().sort_index()
    hd_rows = df[df.hd]

    sub_tables = []
    for s in MAIN:
        rows = [(g, m(sel_d)) for g, f in SUBGROUPS.items() if len(sel_d := sc(s)[f(sc(s))])]
        sub_tables.append(f"### {SCENARIOS[s]}\n\n{table(rows, SUB_COLS, 'subgroup')}")

    stress_rows = [
        ("2 levels, recorded = true (all)", m(sc("c_2levels"))),
        ("2 levels, drawn 60 min earlier than recorded (all)", m(sc("d_time_minus60"))),
        ("2 levels, drawn 60 min later than recorded (all)", m(sc("d_time_plus60"))),
        ("2 levels, HD entered correctly (HD only)", m(sc("c_2levels", hd_rows))),
        ("2 levels, HD entered as non-HD (HD only)", m(sc("e_dial_flipped"))),
    ]
    v1_rows = [
        (f"correctly specified: simulated and estimated V1 {baseline_v1:g} L", m(sc("c_2levels"))),
        (f"misspecified: simulated V1 {alternative_v1:g} L; estimated V1 {baseline_v1:g} L", m(sc(V1_MISSPEC))),
    ]
    v1_pair = sc("c_2levels")[["pid", "auc_med"]].merge(
        sc(V1_MISSPEC)[["pid", "auc_med"]], on="pid", suffixes=("_correct", "_misspec"),
        validate="one_to_one",
    )
    v1_delta_q = np.percentile((v1_pair.auc_med_misspec / v1_pair.auc_med_correct - 1.0) * 100.0, [5, 50, 95])
    width_rows = [(SCENARIOS[s], m(sc(s))) for s in MAIN]
    is_df = df[df.scenario.isin(IS_SCENARIOS)].dropna(subset=["auc_is_med"])
    ess = is_df.is_ess
    is_rows = []
    for s in IS_SCENARIOS:
        d = sc(s, is_df)
        is_rows += [(f"{SCENARIOS[s]}: engine (MAP + Laplace + SIR)", m(d)),
                    (f"{SCENARIOS[s]}: exact posterior median", metrics(d, "auc", "is_med", reps, bseed, "auc_is"))]

    return f"""# VancoBayes simulation-estimation study

**Educational demo. Not for clinical use.**

Generated by `validation/run_study.py` (rerun to regenerate). Requirements: REQ-039, REQ-068.
Run: N = {n} virtual patients, simulation seed {cfg['seed']}, estimation seed {cfg['seed'] + 2} + patient id,
bootstrap seed {bseed}, {cfg['workers']} worker processes, wall time {cfg['runtime_s']:.0f} s
(Python {platform.python_version()}, numpy {np.__version__}).

## Methods

**Model.** Goti 2018 two-compartment model from `vancobayes/model_goti2018.json`: CL = 4.5 (CrCl/120)^0.8 0.7^DIAL,
V1 = 58.4 (WT/70) 0.5^DIAL, Q = 6.5, V2 = 38.4; log-normal IIV with omega² CL {om2[0]:.4f}, V1 {om2[1]:.4f},
V2 {om2[2]:.4f}; residual error Y = f (1 + eps_prop) + eps_add, proportional SD {prop}, additive SD {add} mg/L.
The correctly specified scenarios use the same model and parameters to simulate and estimate. The paired V1
misspecification arm simulates population V1 = {alternative_v1:g} L and estimates with V1 = {baseline_v1:g} L.

**Virtual patients** (`validation/simulate.py`). Sex male with p = 0.535; HD with p = 0.185 (here {hd_n}/{n},
{hd_n / n * 100:.1f}%). Age normal(57, 18) truncated to 18-101 y. Height normal by sex (male 176 ± 7.5 cm,
female 162 ± 7 cm, truncated). Weight lognormal by sex (median 84 kg male, 73 kg female) truncated to 33-255 kg.
SCr: non-HD lognormal (median 1.0 mg/dL, log-SD 0.45) truncated to 0.4-6.0; HD uniform 5-12 mg/dL.
CrCl by `vancobayes.crcl.cockcroft_gault` (total body weight, SCr floor 1.0 for age >= 65, cap 150 mL/min);
typical parameters by `vancobayes.model.typical_params`; true individual parameters = typical × exp(eta),
eta ~ N(0, omega²), diagonal.

Simulated covariates (min / median / max): age {q.age[0.0]:.0f} / {q.age[0.5]:.0f} / {q.age[1.0]:.0f} y;
weight {q.weight_kg[0.0]:.0f} / {q.weight_kg[0.5]:.0f} / {q.weight_kg[1.0]:.0f} kg;
model CrCl {q.crcl_model[0.0]:.0f} / {q.crcl_model[0.5]:.0f} / {q.crcl_model[1.0]:.0f} mL/min
(Goti: age 17-101, median 57; weight 33-255, median 79; CrCl 4-150, median 62).

**Dosing.** Loading 25 mg/kg rounded to 250 mg, max 3000 mg, at t = 0. Maintenance 15 mg/kg rounded to 250 mg
(max 3000 mg per dose, 4500 mg/day), starting one interval after the loading dose. Interval: q48h if HD or
CrCl < 30, q24h if CrCl 30-60, q12h if 60-100, q8h if >= 100 mL/min. Infusion 1 h per g, min 1 h, rounded up
to 0.5 h. Intervals simulated: {', '.join(f'q{t:.0f}h {c}' for t, c in taus.items())}.
True AUC24 = maintenance daily dose / true CL (steady state). True AUC24 distribution: median {auc.median():.0f},
below {lo:.0f}: {(auc < lo).mean() * 100:.1f}%, {lo:.0f}-{hi:.0f}: {((auc >= lo) & (auc <= hi)).mean() * 100:.1f}%,
above {hi:.0f}: {(auc > hi).mean() * 100:.1f}%.

**Sampling.** Trough drawn uniform 0-60 min before maintenance dose {N_MAINT}; peak drawn uniform 1-2 h after
the end of maintenance dose {N_MAINT - 1} (same interval). Observed = true concentration with residual error as
above. LLOQ {LLOQ_MG_L:g} mg/L: observations below are dropped (not imputed, no censoring likelihood);
{lloq_b} patients lost their trough in scenario b (estimated from prior only), {lloq_c} lost >= 1 level in
scenario c, and {lloq_v1} lost >= 1 level in the paired V1 arm.

**Estimation.** `vancobayes.estimation.estimate` (the function the app's `service.run_estimate` calls): MAP, then
Laplace approximation used as an inflated proposal for sampling-importance-resampling (SIR) against the exact
posterior, {cfg['n_samples']} posterior samples per fit. Dose history passed = loading +
{N_MAINT} maintenance doses.

**Scenarios.** (a) prior only; (b) trough; (c) peak + trough; (d) as (c) but actual draw time 60 min later
(d+) or earlier (d-) than recorded, both levels shifted, same residual draws (in d+ every trough was
actually drawn 0-60 min after the next dose started, during its infusion; in d- the peak falls 0-1 h after
infusion end); (e) as (c) with DIAL entered as 0
for HD patients (HD subset only); (f) as (c), but concentrations simulated with population V1 =
{alternative_v1:g} L and estimated with the deployed V1 = {baseline_v1:g} L. Scenario f uses the same patients,
covariates, doses, sampling times, eta values and residual draws as scenario c; only population V1 differs.

**Metrics** (est = posterior median unless stated; PE = (est - true) / true × 100). MPE = mean PE;
RMSE = sqrt(mean PE²); median APE = median |PE|; within ±15/20% = share with |PE| <= 15/20;
90% PI coverage = share of patients with true value inside posterior 5th-95th percentile; target
classification accuracy = share where (true AUC24 in {lo:.0f}-{hi:.0f}) equals (estimated AUC24 in
{lo:.0f}-{hi:.0f}); GM ratio bias = (exp(mean ln(est / true)) - 1) × 100. 95% CIs for MPE and RMSE:
percentile bootstrap over patients, {reps} replicates. MPE on the relative scale is not 0 for a median-unbiased
log-normal estimator: for prior only, expected AUC24 and CL MPE = exp(omega²_CL / 2) - 1 =
{(np.exp(om2[0] / 2) - 1) * 100:.1f}%, with GM ratio bias 0; GM ratio bias is reported to separate the two.

## Main results: AUC24 (posterior median)

{table([(SCENARIOS[s], m(sc(s))) for s in MAIN], MAIN_COLS)}

![Estimated vs true AUC24](figures/auc_scatter.png)

![AUC24 percent error](figures/auc_percent_error.png)

### AUC24 (MAP point estimate)

{table([(SCENARIOS[s], m(sc(s), est="map")) for s in MAIN], MAIN_COLS)}

### CL (posterior median)

{table([(SCENARIOS[s], m(sc(s), "cl")) for s in MAIN], CL_COLS)}

### Reference: exact posterior by importance sampling

Same patients, levels and likelihood; posterior computed by importance sampling with the prior as proposal
({IS_DRAWS} draws per fit; effective sample size min {ess.min():.0f}, median {ess.median():.0f}). Engine rows use
the engine's SIR samples.

{table(is_rows, MAIN_COLS)}

### Interval width

{table(width_rows, ('n', 'rel_width', 'cov90'))}

![Interval width](figures/interval_width.png)

## Subgroups: AUC24 (posterior median)

{(chr(10) * 2).join(sub_tables)}

## Stress scenarios: AUC24 (posterior median)

{table(stress_rows, MAIN_COLS)}

![Stress scenarios](figures/stress.png)

## V1 parameter-misspecification arm

This paired arm tests the documented V1 conflict in `vancobayes/model_goti2018.json`. It does not identify
which value is correct. True AUC24 is unchanged because clearance and dose are held fixed.

{table(v1_rows, MAIN_COLS)}

Changing only simulated population V1 from {baseline_v1:g} L to {alternative_v1:g} L changes AUC24 MPE from
{v1_rows[0][1]['mpe']:.1f}% to {v1_rows[1][1]['mpe']:.1f}%, RMSE from {v1_rows[0][1]['rmse']:.1f}% to
{v1_rows[1][1]['rmse']:.1f}%, and 90% coverage from {v1_rows[0][1]['cov90']:.1f}% to
{v1_rows[1][1]['cov90']:.1f}%. The paired relative change in the posterior-median AUC24 is
{v1_delta_q[1]:.1f}% (median; 5th-95th percentile {v1_delta_q[0]:.1f}% to {v1_delta_q[2]:.1f}%).

## Limitations

- Only the documented population-V1 conflict is tested as parameter misspecification. All other scenarios use
  the same model, parameter values, covariate equations and residual model to simulate and estimate. No
  structural or external-model misspecification is tested, so real-world predictive accuracy will be worse.
- This study evaluates steady-state AUC24 estimation from synthetic dose and level histories. It does not
  evaluate the accuracy of 24- or 48-hour concentration or interval-AUC forecasts, the no-additional-dose
  scenario, or user-entered proposed regimens against independent outcomes. Forecasts reuse the fitted
  posterior and assume unchanged pharmacokinetics and renal function throughout the horizon; they are not
  clinical validation.
- Model parameters themselves are secondary-verified only (see `docs/pk_model_spec.md`); CrCl handling in HD
  is unverified and is simulated exactly as the engine computes it.
- Covariate distributions are synthetic approximations of reported summaries (no SCr distribution was
  published); dosing nomogram is a simple empiric rule, so the true AUC24 distribution is skewed high.
- BLQ observations dropped; no M3 likelihood. Steady-state AUC24 assumes current regimen and stable renal function;
  HD sessions, CRRT and time-varying CrCl are not simulated.
- Posterior summaries come from SIR samples. Against the exact posterior on the same data, AUC24 GM ratio
  bias is {is_rows[0][1]['gmb']:.1f}% (engine) vs {is_rows[1][1]['gmb']:.1f}% (exact) with 1 level and
  {is_rows[2][1]['gmb']:.1f}% vs {is_rows[3][1]['gmb']:.1f}% with 2 levels; 90% coverage
  {is_rows[0][1]['cov90']:.1f}% vs {is_rows[1][1]['cov90']:.1f}% and {is_rows[2][1]['cov90']:.1f}% vs
  {is_rows[3][1]['cov90']:.1f}%. An earlier engine version sampled the Gaussian Laplace approximation directly;
  because the CL posterior is skewed (mode above median) it gave GM bias -7.7% / -6.7% and coverage 84.8% / 85.5%
  (1 / 2 levels) in this same study, which motivated the SIR step (DECISIONS.md D-033). Remaining coverage below
  90% is shared by the exact posterior (dropped BLQ levels, finite sample).
- Target classification accuracy depends on how many true AUCs fall near the 400-600 band; with the simple
  empiric nomogram most true AUCs lie above 600 and few HD patients fall inside the band, so accuracy is inflated
  and uninformative in the HD stress rows. Prefer MPE, RMSE and coverage.
- The study ran on the Python/numpy versions in the header; the engine is pure numpy/scipy and its unit tests also
  run on Python 3.12 in CI and Docker.
- Adding a peak to the trough changes RMSE from {width_rows[1][1]['rmse']:.1f}% to {width_rows[2][1]['rmse']:.1f}%
  and median 90% interval width from {width_rows[1][1]['rel_width']:.0f}% to {width_rows[2][1]['rel_width']:.0f}%
  of the median: with the model's residual error (22.7% + 3.4 mg/L) the peak carries little extra information on CL.
- Stress scenarios: 60 min draw-time error (both levels, same direction) changes MPE from
  {stress_rows[0][1]['mpe']:.1f}% to {stress_rows[1][1]['mpe']:.1f}% (early) and {stress_rows[2][1]['mpe']:.1f}%
  (late), and coverage from {stress_rows[0][1]['cov90']:.1f}% to {stress_rows[1][1]['cov90']:.1f}% /
  {stress_rows[2][1]['cov90']:.1f}%. HD entered as non-HD changes HD-subset MPE from
  {stress_rows[3][1]['mpe']:.1f}% to {stress_rows[4][1]['mpe']:.1f}% and coverage from
  {stress_rows[3][1]['cov90']:.1f}% to {stress_rows[4][1]['cov90']:.1f}%. Only these two hazards were
  quantified as input errors; the separate paired arm quantifies only the V1 parameter conflict.
"""


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--n", type=int, default=2000)
    ap.add_argument("--seed", type=int, default=20261212)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--n-samples", type=int, default=500)
    ap.add_argument("--boot", type=int, default=1000)
    ap.add_argument("--out", type=Path, default=OUT)
    a = ap.parse_args(argv)

    t0 = time.perf_counter()
    model = load_model()
    v1_model = deepcopy(model)
    v1_model["theta"]["V1"]["value"] = v1_model["theta"]["V1"]["alternative_value"]
    pats = simulate_population(a.n, a.seed, model)
    v1_pats = simulate_population(a.n, a.seed, v1_model)
    jobs = [(p, v1_p, a.n_samples, a.seed + 2) for p, v1_p in zip(pats, v1_pats, strict=True)]
    with mp.Pool(a.workers) as pool:
        rows = [r for rs in pool.imap(run_patient, jobs, chunksize=16) for r in rs]
    df = pd.DataFrame(rows)
    runtime = time.perf_counter() - t0

    a.out.mkdir(parents=True, exist_ok=True)
    figs = a.out / "figures"
    figs.mkdir(exist_ok=True)
    df.to_csv(a.out / "results.csv", index=False, float_format="%.6g")
    _style()
    fig_scatter(df, figs / "auc_scatter.png")
    fig_pe(df, figs / "auc_percent_error.png")
    fig_width(df, figs / "interval_width.png")
    fig_stress(df, figs / "stress.png")
    cfg = {"seed": a.seed, "workers": a.workers, "n_samples": a.n_samples, "boot": a.boot, "runtime_s": runtime}
    (a.out / "report.md").write_text(build_report(df, cfg), encoding="utf-8")
    print(f"done: {a.n} patients, {len(df)} rows, estimation {runtime:.0f} s -> {a.out}")


if __name__ == "__main__":
    main()
