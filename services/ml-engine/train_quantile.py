"""Quantile LightGBM: prediksi dwell per kuantil untuk klasifikasi FAST/MEDIUM/SLOW.

Model median tunggal cenderung "regresi ke mean" sehingga kontainer long-dwell
(di atas 2 minggu) dijawab terlalu pendek. Untuk penataan yard, kontainer long-dwell
inilah yang paling mahal bila salah blok -> butuh kuantil tinggi yang terpisah.

Jalankan: python train_quantile.py [--variant pre_arrival_strict|pre_arrival|post_discharge]
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd
from scipy.stats import spearmanr
from sklearn.metrics import mean_absolute_error

from features import (
    POST_SPEC,
    PRE_SPEC,
    PRE_STRICT_SPEC,
    QUANTILES,
    REGIME_END,
    TARGET,
    build_matrix,
    clock_features,
    load_cases,
    within_period_split,
)
from train import DWELL_BINS, DWELL_LABELS, bucket_report, prepare

ML_ROOT = Path(__file__).resolve().parent
ARTIFACTS = ML_ROOT / "artifacts"

SPECS = {s.variant: s for s in (PRE_STRICT_SPEC, PRE_SPEC, POST_SPEC)}

# Mau "fast-moving" lebih ketat -> ambang q25 ; "slow" pakai q90.
CLUSTER_LABELS = {0: "FAST", 1: "MEDIUM", 2: "SLOW"}


def q_model(q: float) -> lgb.LGBMRegressor:
    return lgb.LGBMRegressor(
        objective="quantile",
        alpha=q,
        n_estimators=1200,
        learning_rate=0.03,
        num_leaves=63,
        min_child_samples=50,
        subsample=0.85,
        subsample_freq=1,
        colsample_bytree=0.85,
        reg_lambda=1.0,
        random_state=42,
        n_jobs=-1,
        verbose=-1,
    )


def coverage_at_quantile(y: np.ndarray, pred: np.ndarray, q: float) -> float:
    return round(float(np.mean(y <= pred) * 100), 2)


def pinball_loss(y: np.ndarray, pred: np.ndarray, q: float) -> float:
    d = y - pred
    return round(float(np.mean(np.maximum(q * d, (q - 1) * d))), 3)


def cluster_from_quantiles(p25: np.ndarray, p50: np.ndarray, p90: np.ndarray, fast_h=48.0, slow_h=96.0):
    """Aturan triage: label ditentukan median; contingency dari q90."""
    labels = np.ones(len(p25), dtype=int)          # MEDIUM
    labels[p50 <= fast_h] = 0                       # FAST
    labels[p50 > slow_h] = 2                        # SLOW
    return labels


def build_cluster_table(n, p25, p50, p90):
    lab = cluster_from_quantiles(p25, p50, p90)
    return pd.DataFrame({
        "cluster": lab,
        "label": [CLUSTER_LABELS[int(x)] for x in lab],
        "p25_h": np.round(p25, 1),
        "median_h": np.round(p50, 1),
        "p90_h": np.round(p90, 1),
        "rehandling_risk": np.where(
            (lab == 0), np.where(p90 > 96, "HIGH", "LOW"),
            np.where((lab == 1), np.where(p90 > 168, "HIGH", "MEDIUM"), "LOW"),
        ),
    })


def evaluate(y: np.ndarray, preds: dict[float, np.ndarray], labels: pd.Series) -> dict:
    out = {}
    for q, p in preds.items():
        out[f"q{int(q * 100)}"] = {
            "coverage_pct": coverage_at_quantile(y, p, q),
            "pinball": pinball_loss(y, p, q),
            "mae_h": round(float(mean_absolute_error(y, p)), 2),
        }
    p50 = preds[0.50]
    base = np.full(len(y), float(np.median(y[::2])))
    out["median_vs_baseline"] = {
        "median_model_mae_h": round(float(mean_absolute_error(y, p50)), 2),
        "baseline_mae_h": round(float(mean_absolute_error(y, base)), 2),
        "spearman_rho": round(float(spearmanr(y, p50).statistic), 4),
    }
    q90 = preds[0.90]
    out["long_dwell_hit"] = {
        "recall_long_dwell_pct": round(
            float(((y > 96) & (q90 > 96)).sum() / max((y > 96).sum(), 1) * 100), 2
        ),
        "precision_long_dwell_pct": round(
            float(((y > 96) & (q90 > 96)).sum() / max((q90 > 96).sum(), 1) * 100), 2
        ),
        "q90_gt_96h_pct": round(float(np.mean(q90 > 96) * 100), 2),
    }
    bins = DWELL_BINS
    t20 = pd.cut(pd.Series(y), bins=bins, labels=DWELL_LABELS)
    p90s = pd.Series(q90)
    tab = []
    for label, idx in t20.groupby(t20, observed=True).groups.items():
        tab.append({
            "true_bucket": str(label),
            "n": int(len(idx)),
            "q90_median_h": round(float(p90s.loc[idx].median()), 1),
            "pct_q90_above_168h": round(float(np.mean(p90s.loc[idx] > 168) * 100), 1),
        })
    out["q90_by_true_bucket"] = tab
    out["cluster_distribution_pct"] = {
        str(k): round(float(v * 100), 2) for k, v in labels.value_counts(normalize=True).items()
    }
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--variant", default="pre_arrival_strict", choices=list(SPECS))
    ap.add_argument("--since", default=str(REGIME_END.date()))
    args = ap.parse_args()

    spec = SPECS[args.variant]
    df = clock_features(load_cases(start=args.since))
    train, test = within_period_split(df)
    print(f"{args.variant}: train={len(train):,} test={len(test):,} "
          f"({df['ts_vessel_atb'].min().date()}~{df['ts_vessel_atb'].max().date()})")

    X_tr, y_tr = build_matrix(train, spec)
    X_te, y_te = build_matrix(test, spec)
    X_tr, X_te = prepare(X_tr, spec), prepare(X_te, spec)

    models = {}
    preds = {}
    for q in QUANTILES:
        m = q_model(q)
        m.fit(X_tr, y_tr)
        models[q] = m
        preds[q] = m.predict(X_te)
        print(f"  q{int(q * 100):>2} trained")

    # Pastikan kuantil monoton (crossing mungkin terjadi pada pohon terpisah)
    stack = np.vstack([preds[q] for q in sorted(QUANTILES)])
    stack = np.maximum.accumulate(stack, axis=0)
    for i, q in enumerate(sorted(QUANTILES)):
        preds[q] = stack[i]

    labels = build_cluster_table(len(test), preds[0.25], preds[0.50], preds[0.90])["label"]
    report = evaluate(y_te.to_numpy(), preds, labels)
    report["variant"] = args.variant
    report["features"] = spec.columns
    report["n_test"] = int(len(test))

    print(f"\n  kuantil        coverage  pinball  MAE")
    for k in [f"q{int(q * 100)}" for q in QUANTILES]:
        r = report[k]
        print(f"  {k:<10} {r['coverage_pct']:>8.2f}% {r['pinball']:>8.2f} {r['mae_h']:>7.2f}")
    print(f"\n  median model MAE {report['median_vs_baseline']['median_model_mae_h']} h "
          f"| baseline {report['median_vs_baseline']['baseline_mae_h']} h "
          f"| rho {report['median_vs_baseline']['spearman_rho']}")
    print(f"  long-dwell (>96h): recall q90 {report['long_dwell_hit']['recall_long_dwell_pct']}% | "
          f"precision {report['long_dwell_hit']['precision_long_dwell_pct']}%")
    print("  q90 per bucket aktual:")
    for row in report["q90_by_true_bucket"]:
        print(f"     {row['true_bucket']:>6} n={row['n']:>6} q90_med={row['q90_median_h']:>7}h "
              f"| q90>168h {row['pct_q90_above_168h']:>5}%")
    print(f"  distribusi klaster: {report['cluster_distribution_pct']}")

    joblib.dump({
        "models": models, "spec": spec, "quantiles": list(QUANTILES),
        "cluster_labels": CLUSTER_LABELS,
        "thresholds": {"fast_h": 48.0, "slow_h": 96.0},
        "trained_at": pd.Timestamp.now().isoformat(),
    }, ARTIFACTS / f"quantile_{args.variant}.joblib")

    path = ARTIFACTS / "quantile_report.json"
    existing = json.loads(path.read_text()) if path.exists() else {}
    existing[args.variant] = report
    path.write_text(json.dumps(existing, indent=2))
    print(f"\n  saved -> artifacts/quantile_{args.variant}.joblib + quantile_report.json")


if __name__ == "__main__":
    main()
