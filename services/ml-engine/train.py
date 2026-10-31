"""Training Dock-Sense: LightGBM + XGBoost, 3 varian, evaluasi anti-drift + konformal.

Jalankan:  python train.py [--split time|random|within]

Output: artifacts/<variant>.joblib, metrics.json, model_card.json
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd
import xgboost as xgb
from scipy.stats import spearmanr
from sklearn.metrics import mean_absolute_error, mean_squared_error
from sklearn.model_selection import KFold

from features import (
    POST_SPEC,
    PRE_SPEC,
    PRE_STRICT_SPEC,
    REGIME_END,
    TARGET,
    FeatureSpec,
    build_matrix,
    clock_features,
    load_cases,
    random_split,
    time_based_split,
    within_period_split,
)

ML_ROOT = Path(__file__).resolve().parent
ARTIFACTS = ML_ROOT / "artifacts"
ARTIFACTS.mkdir(exist_ok=True)

RANDOM_STATE = 42
CONFORMAL_ALPHAS = (0.05, 0.10, 0.20)
DWELL_BINS = [0.5, 24, 48, 96, 168, 336, 1500]
DWELL_LABELS = ["<=1d", "1-2d", "2-4d", "4-7d", "1-2wk", ">2wk"]


def metrics(y_true: np.ndarray, y_pred: np.ndarray) -> dict:
    y_pred = np.clip(y_pred, 0.5, None)
    rmse = float(np.sqrt(mean_squared_error(y_true, y_pred)))
    mae = float(mean_absolute_error(y_true, y_pred))
    mape = float(np.mean(np.abs(y_true - y_pred) / np.clip(y_true, 1e-6, None)) * 100)
    rho = float(spearmanr(y_true, y_pred).statistic)
    return {
        "rmse_h": round(rmse, 3),
        "mae_h": round(mae, 3),
        "mape_pct": round(mape, 2),
        "spearman_rho": round(rho, 4),
        "within_24h_pct": round(float(np.mean(np.abs(y_true - y_pred) <= 24) * 100), 2),
        "within_12h_pct": round(float(np.mean(np.abs(y_true - y_pred) <= 12) * 100), 2),
    }


def make_lgb(seed: int = RANDOM_STATE) -> lgb.LGBMRegressor:
    return lgb.LGBMRegressor(
        objective="regression_l1",  # median regression: tahan ekor panjang dwell time
        metric="mae",
        n_estimators=900,
        learning_rate=0.03,
        num_leaves=63,
        min_child_samples=60,
        subsample=0.85,
        subsample_freq=1,
        colsample_bytree=0.85,
        reg_alpha=0.1,
        reg_lambda=1.0,
        random_state=seed,
        n_jobs=-1,
        verbose=-1,
    )


def make_xgb(seed: int = RANDOM_STATE) -> xgb.XGBRegressor:
    return xgb.XGBRegressor(
        objective="reg:absoluteerror",
        n_estimators=700,
        learning_rate=0.04,
        max_depth=7,
        min_child_weight=40,
        subsample=0.85,
        colsample_bytree=0.85,
        reg_alpha=0.1,
        reg_lambda=1.0,
        tree_method="hist",
        random_state=seed,
        n_jobs=-1,
        enable_categorical=True,
        eval_metric="mae",
    )


def prepare(X: pd.DataFrame, spec: FeatureSpec) -> pd.DataFrame:
    out = X.copy()
    for c in spec.categorical:
        out[c] = out[c].astype("category")
    return out


def conformal_quantiles(y_true: np.ndarray, y_pred: np.ndarray) -> dict:
    resid = np.abs(y_true - y_pred)
    return {
        str(int(round((1 - a) * 100))): round(float(np.quantile(resid, 1 - a)), 3)
        for a in CONFORMAL_ALPHAS
    }


def cv_oof(X: pd.DataFrame, y: pd.Series, make_model, folds: int = 5) -> np.ndarray:
    """K-Fold sesuai proposal §3.5.3 (K = 5) untuk kalibrasi konformal OOF."""
    oof = np.zeros(len(X))
    kf = KFold(n_splits=folds, shuffle=True, random_state=RANDOM_STATE)
    for tr, va in kf.split(X):
        m = make_model()
        m.fit(X.iloc[tr], y.iloc[tr])
        oof[va] = m.predict(X.iloc[va])
    return oof


def bucket_report(y: np.ndarray, pred: np.ndarray) -> list[dict]:
    b = pd.cut(pd.Series(y), bins=DWELL_BINS, labels=DWELL_LABELS)
    g = pd.DataFrame({"y": y, "pred": pred}).groupby(b, observed=True)
    out = []
    for label, grp in g:
        out.append({
            "bucket": str(label),
            "n": int(len(grp)),
            "true_median_h": round(float(grp["y"].median()), 1),
            "pred_median_h": round(float(grp["pred"].median()), 1),
        })
    return out


def make_split(df: pd.DataFrame, mode: str):
    if mode == "time":
        return time_based_split(df)
    if mode == "random":
        return random_split(df)
    if mode == "within":
        return within_period_split(df)
    raise ValueError(mode)


def train_variant(df: pd.DataFrame, spec: FeatureSpec, split_mode: str, tag: str) -> dict:
    print(f"\n{'=' * 74}\nVARIAN: {spec.variant.upper()}  split={split_mode}  "
          f"{len(spec.columns)} fitur\n{'=' * 74}")
    train, test = make_split(df, split_mode)
    print(f"train={len(train):,} {train['ts_vessel_atb'].min().date()}~{train['ts_vessel_atb'].max().date()}  "
          f"test={len(test):,}  median test {test[TARGET].median():.1f}h vs train {train[TARGET].median():.1f}h")

    X_tr, y_tr = build_matrix(train, spec)
    X_te, y_te = build_matrix(test, spec)
    X_tr, X_te = prepare(X_tr, spec), prepare(X_te, spec)

    results: dict = {
        "variant": spec.variant, "split": split_mode, "features": spec.columns,
        "n_train": int(len(train)), "n_test": int(len(test)), "notes": spec.notes,
        "models": {},
    }

    fitted, base_preds = {}, {}
    for name, factory in [("lightgbm", make_lgb), ("xgboost", make_xgb)]:
        t0 = time.perf_counter()
        model = factory()
        model.fit(X_tr, y_tr)
        fit_s = time.perf_counter() - t0
        pred = np.clip(model.predict(X_te), 0.5, None)
        base_preds[name], fitted[name] = pred, model
        m = metrics(y_te.to_numpy(), pred)
        m["fit_seconds"] = round(fit_s, 1)
        results["models"][name] = m
        print(f"  {name:<10} RMSE={m['rmse_h']:>7.2f}  MAE={m['mae_h']:>6.2f}  "
              f"rho={m['spearman_rho']:>6.3f}  ±24h={m['within_24h_pct']:>5.1f}%  ({fit_s:.0f}s)")

    ens = np.median(np.vstack([base_preds["lightgbm"], base_preds["xgboost"]]), axis=0)
    results["models"]["ensemble_median"] = metrics(y_te.to_numpy(), ens)
    e = results["models"]["ensemble_median"]
    print(f"  {'ensemble':<10} RMSE={e['rmse_h']:>7.2f}  MAE={e['mae_h']:>6.2f}  "
          f"rho={e['spearman_rho']:>6.3f}  ±24h={e['within_24h_pct']:>5.1f}%")

    baseline = np.full(len(y_te), float(np.median(y_tr)))
    results["models"]["baseline_median"] = metrics(y_te.to_numpy(), baseline)
    b = results["models"]["baseline_median"]
    print(f"  {'baseline':<10} RMSE={b['rmse_h']:>7.2f}  MAE={b['mae_h']:>6.2f}  "
          f"rho={b['spearman_rho']:>6.3f}  ±24h={b['within_24h_pct']:>5.1f}%")

    results["bucket_analysis"] = bucket_report(y_te.to_numpy(), ens)
    print("  akurasi per bucket dwell (pred vs true median):")
    for row in results["bucket_analysis"]:
        print(f"     {row['bucket']:>6}  n={row['n']:>6}  true={row['true_median_h']:>7}h  pred={row['pred_median_h']:>6}h")

    print("  -> conformal calibration (OOF 5-fold, proposal §3.5.3)...")
    oof_ens = np.median(np.vstack([
        cv_oof(X_tr, y_tr, make_lgb), cv_oof(X_tr, y_tr, make_xgb),
    ]), axis=0)
    results["conformal"] = conformal_quantiles(y_tr.to_numpy(), oof_ens)

    coverage = {}
    for lvl, q in results["conformal"].items():
        lo, hi = ens - q, ens + q
        coverage[lvl] = round(float(np.mean((y_te >= lo) & (y_te <= hi)) * 100), 2)
    results["empirical_coverage_pct"] = coverage
    print(f"     interval ±{list(results['conformal'].values())} jam | coverage {coverage}")

    joblib.dump(
        {"models": fitted, "spec": spec, "conformal": results["conformal"],
         "trained_at": pd.Timestamp.now().isoformat()},
        ARTIFACTS / f"{tag}.joblib",
    )
    print(f"  saved -> artifacts/{tag}.joblib")
    return results


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", choices=["time", "random", "within"], default="within")
    ap.add_argument("--since", default=None, help="potong awal periode, ex 2021-07-01")
    ap.add_argument("--tag-suffix", default="")
    args = ap.parse_args()

    start = args.since or REGIME_END
    df = load_cases(start=start)
    df = clock_features(df)
    print(f"Dataset: {len(df):,} kontainer | periode {df['ts_vessel_atb'].min().date()}~"
          f"{df['ts_vessel_atb'].max().date()} | dwell median {df[TARGET].median():.1f} jam")

    all_results = {}
    for spec in (PRE_STRICT_SPEC, PRE_SPEC, POST_SPEC):
        tag = f"{spec.variant}{args.tag_suffix}"
        all_results[spec.variant] = train_variant(df, spec, args.split, tag)

    (ARTIFACTS / "metrics.json").write_text(json.dumps(all_results, indent=2, default=str))

    card = {
        "project": "Dock-Sense",
        "target": TARGET,
        "split_mode": args.split,
        "data_window": {
            "start": str(df["ts_vessel_atb"].min().date()),
            "end": str(df["ts_vessel_atb"].max().date()),
            "n_cases": int(len(df)),
            "dwell_median_h": round(float(df[TARGET].median()), 2),
        },
        "variants": {
            v: {
                "features": r["features"],
                "notes": r["notes"],
                "best_model": min(
                    (k for k in r["models"] if k != "baseline_median"),
                    key=lambda k: r["models"][k]["mae_h"],
                ),
                "metrics": r["models"],
                "bucket_analysis": r["bucket_analysis"],
                "conformal": r["conformal"],
                "empirical_coverage_pct": r["empirical_coverage_pct"],
            }
            for v, r in all_results.items()
        },
    }
    (ARTIFACTS / "model_card.json").write_text(json.dumps(card, indent=2, default=str))
    print("\nSelesai -> artifacts/model_card.json")


if __name__ == "__main__":
    main()
