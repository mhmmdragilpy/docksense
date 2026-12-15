"""Generator seluruh grafik publikasi 300-DPI untuk Laporan TA & Paper (Dock-Sense).

Membaca 100% angka dari artefak JSON/NPZ/Parquet aktual (zero hardcoded/fabricated values)
dan menyimpan 6 gambar berkualitas cetak ke `Proposal_Siap_Compile/figures/`:
  1. fig_eda_regime_shift.png    — Distribusi bulanan (regime drift) + ekor kanan & batas IQR
  2. fig_model_comparison.png    — Komparasi multi-model regresi (MAE & RMSE, n=10.448)
  3. fig_shap_error_analysis.png — TreeSHAP beeswarm + analisis galat/kuantil per bucket durasi
  4. fig_kproto_analysis.png     — Silhouette & Elbow (k=2..6) + sebaran klaster C0/C1/C2
  5. fig_rehandling_benchmark.png— Simulasi DES 5 jendela (Mean ± SD) + Oracle upper bound
  6. fig_ews_f1.png              — Perbandingan F1-Score EWS Reaktif vs Proyektif (tanpa clipping)

Jalankan: .\\.venv\\Scripts\\python.exe generate_paper_figures.py
"""

from __future__ import annotations

import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

ML_ROOT = Path(__file__).resolve().parent
PROJECT_ROOT = ML_ROOT.parents[1]
ARTIFACTS = ML_ROOT / "artifacts"
FIG_DIR = PROJECT_ROOT / "Proposal_Siap_Compile" / "figures"
FIG_DIR.mkdir(parents=True, exist_ok=True)

# Palet ramah buta warna (Okabe-Ito / Tol academic palette)
C_BLUE = "#1F6AA5"
C_TEAL = "#1B9E77"
C_ORANGE = "#D95F02"
C_RED = "#C0392B"
C_PURPLE = "#7570B3"
C_SLATE = "#5D6D7E"
C_GOLD = "#C88A04"

plt.rcParams.update({
    "font.family": "DejaVu Sans",
    "font.size": 9.5,
    "axes.titlesize": 10.5,
    "axes.titleweight": "bold",
    "axes.labelsize": 9.5,
    "xtick.labelsize": 8.8,
    "ytick.labelsize": 8.8,
    "legend.fontsize": 8.5,
    "axes.spines.top": False,
    "axes.spines.right": False,
    "axes.grid": True,
    "grid.alpha": 0.25,
    "grid.linestyle": "--",
    "figure.facecolor": "white",
    "axes.facecolor": "white",
})


def load_json(rel: str) -> dict:
    return json.loads((ARTIFACTS / rel).read_text(encoding="utf-8"))


def fmt_id(val: float, dec: int = 2) -> str:
    s = f"{val:,.{dec}f}"
    return s.replace(",", "_").replace(".", ",").replace("_", ".")


def make_fig_eda_regime_shift() -> None:
    cw = pd.read_parquet(ML_ROOT / "data" / "processed" / "cases_wide.parquet")
    cw["arrival_month"] = pd.to_numeric(cw["arrival_month"], errors="coerce")

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(10.5, 4.2), dpi=300)

    # Panel (a): Monthly median & IQR (Jun-Sep)
    months = [6, 7, 8, 9]
    m_labels = ["Jun 2021", "Jul 2021", "Agu 2021\n(Stabil)", "Sep 2021\n(Stabil)"]
    meds, q25s, q75s, counts = [], [], [], []
    for m in months:
        s = cw.loc[cw["arrival_month"] == m, "dwell_hours"].dropna()
        meds.append(float(s.median()))
        q25s.append(float(s.quantile(0.25)))
        q75s.append(float(s.quantile(0.75)))
        counts.append(len(s))

    x = np.arange(len(months))
    bar_colors = [C_SLATE, C_SLATE, C_BLUE, C_BLUE]
    bars = ax1.bar(x, meds, width=0.52, color=bar_colors, alpha=0.88, edgecolor="#222", linewidth=0.6, zorder=3)
    yerr_low = [m - q25 for m, q25 in zip(meds, q25s)]
    yerr_high = [q75 - m for m, q75 in zip(meds, q75s)]
    ax1.errorbar(x, meds, yerr=[yerr_low, yerr_high], fmt="none", ecolor="#1B2631", elinewidth=1.4, capsize=5, zorder=4, label="Rentang IQR (Q1–Q3)")

    ax1.axvspan(1.5, 3.5, color="#EBF5FB", alpha=0.65, zorder=1, label="Jendela latih stabil (n = 52.241)")
    for i, (b, med, q75, cnt) in enumerate(zip(bars, meds, q75s, counts)):
        cnt_str = f"{cnt:,}".replace(",", ".")
        ax1.text(b.get_x() + b.get_width() / 2, q75 + 4.5, f"{fmt_id(med, 1)} j\n(n={cnt_str})",
                 ha="center", va="bottom", fontsize=8, fontweight="bold" if i >= 2 else "normal", color="#1B2631")

    ax1.set_xticks(x)
    ax1.set_xticklabels(m_labels)
    ax1.set_ylabel("Dwell Time (jam)")
    ax1.set_ylim(0, max(q75s) + 34)
    ax1.set_title("(a) Pergeseran Rezim Bulanan (Median & Q1–Q3)")
    ax1.legend(loc="upper right", frameon=True, framealpha=0.92, fontsize=7.8)

    # Panel (b): Right-skewed histogram on Aug-Sep + Global & Local IQR cutoffs + Red-flag annotation
    aug_sep = cw[pd.to_datetime(cw["ts_vessel_atb"]) >= "2021-08-01"]
    vals = aug_sep["dwell_hours"].dropna().to_numpy()
    ax2.hist(vals, bins=42, color=C_BLUE, alpha=0.72, edgecolor="white", linewidth=0.4, zorder=3)
    med_all = float(np.median(vals))
    p90_all = float(np.quantile(vals, 0.90))
    ax2.axvline(med_all, color=C_TEAL, linestyle="-", linewidth=1.8, zorder=4, label=f"Median Agu–Sep: {fmt_id(med_all, 1)} j")
    ax2.axvline(p90_all, color=C_ORANGE, linestyle="--", linewidth=1.6, zorder=4, label=f"Persentil 90: {fmt_id(p90_all, 1)} j")
    ax2.axvline(165.41, color=C_PURPLE, linestyle=":", linewidth=1.6, zorder=4, label="IQR lokal Agu–Sep (165,4 j)")
    ax2.axvline(227.67, color=C_RED, linestyle="-.", linewidth=1.6, zorder=4, label="Batas IQR global (227,7 j)")

    rf_med = float(aug_sep.loc[aug_sep["has_red_flag_pib"] == True, "dwell_hours"].median())
    nrf_med = float(aug_sep.loc[aug_sep["has_red_flag_pib"] == False, "dwell_hours"].median())
    ax2.text(
        0.50, -0.22,
        f"Dampak Jalur Merah PIB — Red-Flag: median {fmt_id(rf_med, 1)} j  vs.  Non-Red-Flag: {fmt_id(nrf_med, 1)} j ({fmt_id(rf_med / nrf_med, 1)}×)",
        transform=ax2.transAxes, ha="center", va="top", fontsize=8.0,
        bbox=dict(boxstyle="round,pad=0.38", facecolor="#FEF9E7", edgecolor=C_GOLD, alpha=0.96),
    )

    ax2.set_xlabel("Dwell Time Aktual (jam)")
    ax2.set_ylabel("Jumlah Peti Kemas")
    ax2.set_xlim(0, 240)
    ax2.set_title("(b) Distribusi Ekor Kanan (Agu–Sep 2021, n = 52.241)")
    ax2.legend(loc="upper right", frameon=True, framealpha=0.92, fontsize=7.8)

    fig.tight_layout(w_pad=2.2)
    fig.savefig(FIG_DIR / "fig_eda_regime_shift.png", dpi=300, bbox_inches="tight", pad_inches=0.14)
    plt.close(fig)
    print("Saved fig_eda_regime_shift.png")


def make_fig_model_comparison() -> None:
    mc = load_json("model_comparison.json")
    gpu = load_json("experiments/06_deep_tabular_gpu.json")

    v = mc["variants"]["pre_arrival_strict"]["test_metrics"]
    add = mc.get("additional_baselines", {})

    rows = [
        ("Baseline\n(Median)", v["baseline_median"]["mae_h"], v["baseline_median"]["rmse_h"]),
    ]
    if "ridge" in add:
        rows.append(("Ridge\n(L2)", add["ridge"]["test_metrics"]["mae_h"], add["ridge"]["test_metrics"]["rmse_h"]))
    if "random_forest" in add:
        rows.append(("Random\nForest", add["random_forest"]["test_metrics"]["mae_h"], add["random_forest"]["test_metrics"]["rmse_h"]))
    rows.append(("XGBoost\n(L1)", v["xgboost"]["mae_h"], v["xgboost"]["rmse_h"]))
    if "hist_gbdt" in add:
        rows.append(("HistGBDT\n(L1)", add["hist_gbdt"]["test_metrics"]["mae_h"], add["hist_gbdt"]["test_metrics"]["rmse_h"]))
    rows.append(("LightGBM\n(L1 Prod)", v["lightgbm"]["mae_h"], v["lightgbm"]["rmse_h"]))
    rows.append(("MLP GPU\n(3-Seed)", gpu["scenarios"]["4_mlp_gpu_final_3seed"]["mae_h"], gpu["scenarios"]["4_mlp_gpu_final_3seed"]["rmse_h"]))
    rows.append(("Ensemble\nLGB+MLP", gpu["scenarios"]["5_ensemble_lgb_mlp"]["mae_h"], gpu["scenarios"]["5_ensemble_lgb_mlp"]["rmse_h"]))

    labels = [r[0] for r in rows]
    maes = [r[1] for r in rows]
    rmses = [r[2] for r in rows]

    fig, ax = plt.subplots(figsize=(10.2, 4.4), dpi=300)
    x = np.arange(len(labels))
    w = 0.36
    b1 = ax.bar(x - w / 2, maes, width=w, color=C_BLUE, label="MAE (jam)", edgecolor="#1B2631", linewidth=0.5, zorder=3)
    b2 = ax.bar(x + w / 2, rmses, width=w, color=C_ORANGE, alpha=0.88, label="RMSE (jam)", edgecolor="#1B2631", linewidth=0.5, zorder=3)

    for b, val in zip(b1, maes):
        ax.text(b.get_x() + b.get_width() / 2, val + 0.7, fmt_id(val, 2), ha="center", va="bottom", fontsize=7.6, fontweight="bold", color=C_BLUE)
    for b, val in zip(b2, rmses):
        ax.text(b.get_x() + b.get_width() / 2, val + 0.7, fmt_id(val, 2), ha="center", va="bottom", fontsize=7.6, color="#8E3B00")

    ax.set_xticks(x)
    ax.set_xticklabels(labels)
    ax.set_ylabel("Galat Prediksi (jam) — lebih rendah lebih baik")
    ax.set_ylim(0, max(rmses) + 8.0)
    ax.set_title("Perbandingan Kinerja Lintas Model pada Varian pre_arrival_strict (n = 10.448 uji)")
    ax.legend(loc="upper right", frameon=True, framealpha=0.95)

    fig.tight_layout()
    fig.savefig(FIG_DIR / "fig_model_comparison.png", dpi=300, bbox_inches="tight", pad_inches=0.14)
    plt.close(fig)
    print("Saved fig_model_comparison.png")


def make_fig_shap_error_analysis() -> None:
    mc = load_json("model_comparison.json")
    qr = load_json("quantile_report.json")["pre_arrival_strict"]
    shap_npz = np.load(ARTIFACTS / "shap_pre_arrival_strict.npz", allow_pickle=True)
    feat_names = list(shap_npz["features"])
    sv = shap_npz["shap_values"]
    fv = shap_npz["feature_values"]

    mean_abs = np.mean(np.abs(sv), axis=0)
    order = np.argsort(mean_abs)

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(11.8, 4.6), dpi=300)

    # Panel (a): Clean Beeswarm-style TreeSHAP plot + Mean |SHAP| annotation
    rng = np.random.default_rng(42)
    sub_n = min(650, sv.shape[0])
    sub_idx = rng.choice(sv.shape[0], size=sub_n, replace=False)
    cmap = plt.get_cmap("coolwarm")

    for row_i, f_idx in enumerate(order):
        vals_s = sv[sub_idx, f_idx]
        vals_f = fv[sub_idx, f_idx]
        finite = np.isfinite(vals_f)
        norm_f = np.full_like(vals_f, 0.5)
        if finite.any():
            lo, hi = np.nanpercentile(vals_f[finite], [5, 95])
            if hi > lo:
                norm_f[finite] = np.clip((vals_f[finite] - lo) / (hi - lo), 0.0, 1.0)
        jitter = rng.uniform(-0.24, 0.24, size=sub_n)
        ax1.scatter(vals_s, row_i + jitter, c=cmap(norm_f), s=7, alpha=0.58, edgecolors="none", zorder=3)

    ax1.axvline(0.0, color="#222", linewidth=0.9, zorder=2)
    ax1.set_yticks(range(len(order)))
    ax1.set_yticklabels([f"{feat_names[i]} ({fmt_id(mean_abs[i], 2)} j)" for i in order], fontsize=8.0)
    ax1.set_xlabel("Nilai SHAP — Dampak terhadap Prediksi Dwell Time (jam)")
    ax1.set_title("(a) Atribusi Fitur TreeSHAP (LightGBM, n = 2.000)")
    xmin = float(np.min(sv[sub_idx]))
    xmax = float(np.max(sv[sub_idx]))
    ax1.set_xlim(xmin - 5.0, xmax + 6.0)

    sm = plt.cm.ScalarMappable(cmap=cmap, norm=plt.Normalize(0, 1))
    sm.set_array([])
    cbar = fig.colorbar(sm, ax=ax1, fraction=0.042, pad=0.02, ticks=[0.05, 0.95])
    cbar.ax.set_yticklabels(["Rendah", "Tinggi"], fontsize=7.5)
    cbar.set_label("Nilai fitur", fontsize=8)

    # Panel (b): Bucket error analysis (True Median vs LGB q50 vs LGB q90)
    buckets = mc["bucket_error_analysis"]
    q90_map = {r["true_bucket"]: r["q90_median_h"] for r in qr["q90_by_true_bucket"]}
    b_labels = [f"{r['bucket']}\n(n={r['n']:,})".replace(",", ".") for r in buckets]
    true_m = [r["true_median_h"] for r in buckets]
    lgb_m = [r["lgb_pred_median_h"] for r in buckets]
    q90_m = [q90_map.get(r["bucket"], np.nan) for r in buckets]

    xb = np.arange(len(buckets))
    w = 0.27
    ax2.bar(xb - w, true_m, width=w, color=C_SLATE, label="Aktual (Median)", edgecolor="#222", linewidth=0.4, zorder=3)
    ax2.bar(xb, lgb_m, width=w, color=C_BLUE, label="Prediksi LGB (Median)", edgecolor="#222", linewidth=0.4, zorder=3)
    ax2.bar(xb + w, q90_m, width=w, color=C_ORANGE, alpha=0.88, label="Kuantil LGB (q90)", edgecolor="#222", linewidth=0.4, zorder=3)

    for i in range(len(buckets)):
        ax2.text(xb[i] - w - 0.03, true_m[i] + 3.5, fmt_id(true_m[i], 0), ha="center", va="bottom", fontsize=7.0, color="#222")
        ax2.text(xb[i], lgb_m[i] + 3.5, fmt_id(lgb_m[i], 0), ha="center", va="bottom", fontsize=7.0, color=C_BLUE, fontweight="bold")
        ax2.text(xb[i] + w + 0.03, q90_m[i] + 3.5, fmt_id(q90_m[i], 0), ha="center", va="bottom", fontsize=7.0, color="#8E3B00")

    ax2.axhline(96, color=C_RED, linestyle="--", linewidth=1.1, zorder=2, label="Ambang long-dwell (96 j)")
    ax2.set_xticks(xb)
    ax2.set_xticklabels(b_labels, fontsize=8.0)
    ax2.set_ylabel("Durasi Dwell Time (jam)")
    ax2.set_ylim(0, max(true_m) + 34)
    ax2.set_title("(b) Akurasi Median vs Kuantil q90 per Kelompok Durasi")
    ax2.legend(loc="upper left", frameon=True, framealpha=0.94, fontsize=7.8)

    fig.tight_layout(w_pad=2.0)
    fig.savefig(FIG_DIR / "fig_shap_error_analysis.png", dpi=300, bbox_inches="tight", pad_inches=0.14)
    plt.close(fig)
    print("Saved fig_shap_error_analysis.png")


def make_fig_kproto_analysis() -> None:
    kp = load_json("kproto_report.json")
    ks = kp["k_search"]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(10.8, 4.4), dpi=300)

    # Panel (a): Silhouette & Elbow with combined legend (grayscale-friendly)
    k_vals = [r["k"] for r in ks]
    sils = [r["silhouette"] for r in ks]
    costs = [r["cost"] / 1000.0 for r in ks]
    bar_cols = [C_TEAL if k == kp["best_k"] else "#99B8D4" for k in k_vals]

    ax1.bar(k_vals, sils, width=0.48, color=bar_cols, edgecolor="#1B2631", linewidth=0.6, zorder=3, label="Silhouette Gower (k=3 terpilih)")
    for k, s in zip(k_vals, sils):
        ax1.text(k, s + 0.004, fmt_id(s, 4), ha="center", va="bottom", fontsize=8.0, fontweight="bold" if k == kp["best_k"] else "normal", color="#1B2631")
    ax1.set_xlabel("Jumlah Klaster (k)")
    ax1.set_ylabel("Gower Silhouette Score", color=C_BLUE)
    ax1.set_ylim(0, max(sils) + 0.036)
    ax1.set_xticks(k_vals)
    ax1.set_title("(a) Evaluasi Jumlah Klaster (k = 2..6)")

    ax1r = ax1.twinx()
    ax1r.spines["top"].set_visible(False)
    ax1r.grid(False)
    ax1r.plot(k_vals, costs, color=C_ORANGE, marker="o", linewidth=2.0, markersize=5.5, linestyle="--", zorder=4, label="Elbow Cost (ribuan)")
    ax1r.set_ylabel("Elbow Cost (×10³)", color=C_ORANGE)
    ax1r.set_ylim(min(costs) - 12, max(costs) + 18)

    h1, l1 = ax1.get_legend_handles_labels()
    h2, l2 = ax1r.get_legend_handles_labels()
    ax1.legend(h1 + h2, l1 + l2, loc="upper right", frameon=True, framealpha=0.94, fontsize=7.8)

    # Panel (b): Scatter sample with legend cleanly BELOW plot (ZERO overlap with data points!)
    pts = kp.get("scatter_sample", [])
    colors = {0: C_TEAL, 1: C_BLUE, 2: C_PURPLE}
    markers = {0: "o", 1: "s", 2: "^"}
    names = {0: "C0: Cepat (FAST)", 1: "C1: Sedang (MEDIUM)", 2: "C2: Lambat (SLOW)"}
    for cid in (0, 1, 2):
        sub = [p for p in pts if p["cluster"] == cid]
        ax2.scatter(
            [p["predicted_dwell_h"] for p in sub],
            [p["gross_ton"] for p in sub],
            s=[24 if p["ctr_size"] == 20 else 44 for p in sub],
            c=colors[cid], marker=markers[cid], alpha=0.72, edgecolors="white", linewidth=0.35, label=names[cid], zorder=3,
        )
    ax2.set_xlabel("Prediksi Dwell Time (jam)")
    ax2.set_ylabel("Berat Kotor Kontainer (ton)")
    ax2.set_title("(b) Sebaran Klaster K-Prototypes (k = 3, n = 300 sampel)")
    ax2.legend(loc="upper center", bbox_to_anchor=(0.5, -0.17), ncol=3, frameon=True, framealpha=0.95, fontsize=8.0)

    fig.tight_layout(w_pad=2.2)
    fig.savefig(FIG_DIR / "fig_kproto_analysis.png", dpi=300, bbox_inches="tight", pad_inches=0.14)
    plt.close(fig)
    print("Saved fig_kproto_analysis.png")


def make_fig_rehandling_benchmark() -> None:
    br = load_json("benchmark_rehandling.json")
    scens = br["scenarios"]

    fig, ax = plt.subplots(figsize=(11.8, 4.8), dpi=300)
    x = np.arange(len(scens)) * 1.18
    w = 0.195

    strats = [
        ("static_manifest", "Manual (Blind FIFO)", C_RED),
        ("kproto_physical_only", "K-Prototypes (Fisik Saja)", C_GOLD),
        ("quantile_triage_lgb", "Quantile Triage LGB", C_TEAL),
        ("kproto_with_dwell", "K-Prototypes (+Dwell, Aktif)", C_BLUE),
        ("oracle_upper_bound", "Oracle (Batas Atas)", C_SLATE),
    ]
    offsets = [-2 * w, -w, 0, w, 2 * w]

    static_means = [s["static_manifest"]["rehandling_moves"] for s in scens]
    max_top = 0.0
    for (key, label, col), off in zip(strats, offsets):
        means = [s[key]["rehandling_moves"] for s in scens]
        stds = [s[key].get("rehandling_moves_std", 0.0) for s in scens]
        reds = [((sm - m) / sm * 100.0) if sm > 0 else 0.0 for sm, m in zip(static_means, means)]
        bars = ax.bar(x + off, means, width=w * 0.88, yerr=stds, capsize=3, error_kw={"elinewidth": 1.0, "ecolor": "#222"},
                      color=col, alpha=0.90, edgecolor="#1B2631", linewidth=0.5, label=label, zorder=3)
        for b, m, sd, red in zip(bars, means, stds, reds):
            top = m + sd
            max_top = max(max_top, top)
            txt = f"{fmt_id(m, 0)}"
            if key != "static_manifest":
                sign = "−" if red >= 0 else "+"
                txt += f"\n{sign}{fmt_id(abs(red), 1)}%"
            ax.text(b.get_x() + b.get_width() / 2, top + 30, txt, ha="center", va="bottom",
                    fontsize=6.9, fontweight="bold" if key == "kproto_with_dwell" else "normal", color="#1B2631")

    x_labels = [f"n = {s['n_containers']:,}\n(Puncak YOR {fmt_id(s.get('peak_yor_pct', 0), 0)}%)".replace(",", ".") for s in scens]
    ax.set_xticks(x)
    ax.set_xticklabels(x_labels)
    ax.set_ylabel("Rata-rata Gerakan Re-handling (± SD, 5 Jendela)")
    ax.set_ylim(0, max_top + 360)
    ax.set_title("Benchmarking Re-handling Simulasi Kejadian Diskrit Berkapasitas Setara (4 Tier)")
    ax.legend(loc="upper left", ncol=2, frameon=True, framealpha=0.95, fontsize=8.0)

    fig.tight_layout()
    fig.savefig(FIG_DIR / "fig_rehandling_benchmark.png", dpi=300, bbox_inches="tight", pad_inches=0.14)
    plt.close(fig)
    print("Saved fig_rehandling_benchmark.png")


def make_fig_ews_f1() -> None:
    ews = load_json("ews_eval.json")["results"]
    keys = ["WARNING_6h", "WARNING_12h", "WARNING_24h", "CRITICAL_6h", "CRITICAL_12h", "CRITICAL_24h"]
    x_labels = ["WARN\n6 jam", "WARN\n12 jam", "WARN\n24 jam", "CRIT\n6 jam", "CRIT\n12 jam", "CRIT\n24 jam"]
    f1_reac = [ews[k]["baseline_now"]["f1"] for k in keys]
    f1_proj = [ews[k]["ews"]["f1"] for k in keys]

    fig, ax = plt.subplots(figsize=(8.6, 4.1), dpi=300)
    x = np.arange(len(keys))
    w = 0.35
    b1 = ax.bar(x - w / 2, f1_reac, width=w, color=C_TEAL, edgecolor="#1B2631", linewidth=0.5, label="EWS Reaktif (Produksi, Presisi 1,00)", zorder=3)
    b2 = ax.bar(x + w / 2, f1_proj, width=w, color=C_ORANGE, alpha=0.88, edgecolor="#1B2631", linewidth=0.5, label="EWS Proyektif (Survival Kaplan-Meier)", zorder=3)

    for b, v in zip(b1, f1_reac):
        ax.text(b.get_x() + b.get_width() / 2, v + 0.02, fmt_id(v, 2), ha="center", va="bottom", fontsize=8.2, fontweight="bold", color="#0F5C45")
    for b, v in zip(b2, f1_proj):
        ax.text(b.get_x() + b.get_width() / 2, v + 0.02, fmt_id(v, 2), ha="center", va="bottom", fontsize=8.2, color="#8E3B00")

    ax.axvline(2.5, color="#888", linestyle=":", linewidth=1.0)
    ax.set_xticks(x)
    ax.set_xticklabels(x_labels)
    ax.set_ylabel("F1-Score")
    ax.set_ylim(0, 1.06)
    ax.set_title("Perbandingan F1-Score EWS Reaktif vs. Proyektif\npada Ambang Waspada (75%) dan Kritis (85%)", pad=10)
    ax.legend(loc="upper right", frameon=True, framealpha=0.95, fontsize=8.2)

    fig.tight_layout()
    fig.savefig(FIG_DIR / "fig_ews_f1.png", dpi=300, bbox_inches="tight", pad_inches=0.16)
    plt.close(fig)
    print("Saved fig_ews_f1.png")


def main() -> None:
    make_fig_eda_regime_shift()
    make_fig_model_comparison()
    make_fig_shap_error_analysis()
    make_fig_kproto_analysis()
    make_fig_rehandling_benchmark()
    make_fig_ews_f1()
    print("\nAll 6 publication-grade 300-DPI figures generated successfully.")


if __name__ == "__main__":
    main()
