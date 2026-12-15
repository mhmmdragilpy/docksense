"""Evaluasi komparatif mendalam XGBoost vs LightGBM (Proposal §1.3, §1.6 #3, §3.5.3, §3.6.1).

Menghasilkan `artifacts/model_comparison.json` TANPA menimpa `metrics.json` produksi:
1. Evaluasi 5-Fold Cross-Validation (mean ± SD untuk RMSE, MAE, WAPE, Spearman rho, ±24h, waktu latih)
   untuk XGBoost dan LightGBM pada ketiga varian fitur.
2. Evaluasi test set + uji signifikansi Wilcoxon signed-rank antar galat absolut kontainer.
3. Feature importance (gain, ternormalisasi %) untuk kedua algoritma.
4. Eksperimen Hyperparameter Tuning (Default vs Kandidat Tuned) pada `pre_arrival_strict`.

Jalankan: .\\.venv\\Scripts\\python.exe evaluate_models.py
"""

from __future__ import annotations

import json
import time
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
import xgboost as xgb
from scipy.stats import spearmanr, wilcoxon
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error
from sklearn.model_selection import KFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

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
    time_based_split,
    within_period_split,
)
from train import DWELL_BINS, DWELL_LABELS, RANDOM_STATE, make_lgb, make_xgb, prepare

ML_ROOT = Path(__file__).resolve().parent
ARTIFACTS = ML_ROOT / "artifacts"
ARTIFACTS.mkdir(exist_ok=True)


def calc_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> dict:
    y_pred = np.clip(y_pred, 0.5, None)
    abs_err = np.abs(y_true - y_pred)
    rmse = float(np.sqrt(mean_squared_error(y_true, y_pred)))
    mae = float(mean_absolute_error(y_true, y_pred))
    wape = float(abs_err.sum() / np.clip(np.abs(y_true).sum(), 1e-6, None) * 100)
    mape = float(np.mean(abs_err / np.clip(y_true, 1e-6, None)) * 100)
    rho = float(spearmanr(y_true, y_pred).statistic)
    return {
        "rmse_h": round(rmse, 3),
        "mae_h": round(mae, 3),
        "wape_pct": round(wape, 2),
        "mape_pct": round(mape, 2),
        "spearman_rho": round(rho, 4) if not np.isnan(rho) else None,
        "within_24h_pct": round(float(np.mean(abs_err <= 24) * 100), 2),
        "within_12h_pct": round(float(np.mean(abs_err <= 12) * 100), 2),
    }


def run_5fold_cv(X: pd.DataFrame, y: pd.Series, factory, folds: int = 5) -> dict:
    kf = KFold(n_splits=folds, shuffle=True, random_state=RANDOM_STATE)
    fold_rows = []
    for fold_idx, (tr, va) in enumerate(kf.split(X), start=1):
        t0 = time.perf_counter()
        m = factory()
        m.fit(X.iloc[tr], y.iloc[tr])
        fit_s = time.perf_counter() - t0
        pred = np.clip(m.predict(X.iloc[va]), 0.5, None)
        row = calc_metrics(y.iloc[va].to_numpy(), pred)
        row["fold"] = fold_idx
        row["fit_seconds"] = round(fit_s, 2)
        fold_rows.append(row)

    summary = {}
    for k in ("rmse_h", "mae_h", "wape_pct", "spearman_rho", "within_24h_pct", "fit_seconds"):
        vals = [r[k] for r in fold_rows if r[k] is not None]
        summary[f"{k}_mean"] = round(float(np.mean(vals)), 4 if k == "spearman_rho" else 3)
        summary[f"{k}_std"] = round(float(np.std(vals, ddof=1)), 4 if k == "spearman_rho" else 3)
    return {"folds": folds, "summary": summary, "per_fold": fold_rows}


def feature_importance(model, columns: list[str], kind: str) -> list[dict]:
    if kind == "lightgbm":
        raw = model.booster_.feature_importance(importance_type="gain").astype(float)
    else:
        scores = model.get_booster().get_score(importance_type="gain")
        raw = np.array([float(scores.get(c, 0.0)) for c in columns], dtype=float)
    total = float(raw.sum()) or 1.0
    rows = [
        {"feature": c, "importance_pct": round(float(v / total * 100), 2)}
        for c, v in zip(columns, raw)
    ]
    rows.sort(key=lambda r: r["importance_pct"], reverse=True)
    return rows


def evaluate_variant(df: pd.DataFrame, spec: FeatureSpec) -> dict:
    print(f"\n=== VARIAN: {spec.variant} ({len(spec.columns)} fitur) ===")
    train, test = within_period_split(df)
    X_tr, y_tr = build_matrix(train, spec)
    X_te, y_te = build_matrix(test, spec)
    X_tr, X_te = prepare(X_tr, spec), prepare(X_te, spec)
    y_te_np = y_te.to_numpy()

    test_models = {}
    cv_models = {}
    importances = {}
    preds = {}

    for name, factory in (("lightgbm", make_lgb), ("xgboost", make_xgb)):
        print(f"  [{name}] 5-fold CV...")
        cv_models[name] = run_5fold_cv(X_tr, y_tr, factory, folds=5)
        t0 = time.perf_counter()
        model = factory()
        model.fit(X_tr, y_tr)
        fit_s = time.perf_counter() - t0
        pred = np.clip(model.predict(X_te), 0.5, None)
        preds[name] = pred
        m = calc_metrics(y_te_np, pred)
        m["fit_seconds"] = round(fit_s, 2)
        test_models[name] = m
        importances[name] = feature_importance(model, spec.columns, name)
        cv_s = cv_models[name]["summary"]
        print(
            f"  [{name}] test MAE={m['mae_h']:.2f} RMSE={m['rmse_h']:.2f} rho={m['spearman_rho']:.4f} "
            f"| CV5 MAE={cv_s['mae_h_mean']:.2f}±{cv_s['mae_h_std']:.2f} ({m['fit_seconds']:.2f}s)"
        )

    ens = np.median(np.vstack([preds["lightgbm"], preds["xgboost"]]), axis=0)
    test_models["ensemble_median"] = calc_metrics(y_te_np, ens)
    base = np.full(len(y_te_np), float(np.median(y_tr)))
    test_models["baseline_median"] = calc_metrics(y_te_np, base)

    # Uji signifikansi Wilcoxon pada galat absolut per kontainer (LGB vs XGB)
    err_lgb = np.abs(y_te_np - preds["lightgbm"])
    err_xgb = np.abs(y_te_np - preds["xgboost"])
    diff = err_lgb - err_xgb  # negatif = LightGBM lebih kecil galatnya
    stat, pval = wilcoxon(err_lgb, err_xgb, alternative="two-sided")
    stat_test = {
        "test": "Wilcoxon signed-rank (|err_LGB| vs |err_XGB|)",
        "n_test": int(len(y_te_np)),
        "statistic": round(float(stat), 2),
        "p_value": float(pval),
        "significant_005": bool(pval < 0.05),
        "delta_mae_lgb_minus_xgb_h": round(
            float(test_models["lightgbm"]["mae_h"] - test_models["xgboost"]["mae_h"]), 3
        ),
        "delta_rmse_lgb_minus_xgb_h": round(
            float(test_models["lightgbm"]["rmse_h"] - test_models["xgboost"]["rmse_h"]), 3
        ),
        "delta_rho_lgb_minus_xgb": round(
            float(test_models["lightgbm"]["spearman_rho"] - test_models["xgboost"]["spearman_rho"]), 4
        ),
        "median_abs_error_diff_h": round(float(np.median(diff)), 3),
        "lgb_win_rate_pct": round(float(np.mean(err_lgb < err_xgb) * 100), 2),
        "xgb_win_rate_pct": round(float(np.mean(err_xgb < err_lgb) * 100), 2),
        "winner": "lightgbm" if test_models["lightgbm"]["mae_h"] < test_models["xgboost"]["mae_h"] else "xgboost",
    }
    print(
        f"  [Wilcoxon] p={pval:.2e} | ΔMAE={stat_test['delta_mae_lgb_minus_xgb_h']:+.3f}h | "
        f"LGB win={stat_test['lgb_win_rate_pct']:.1f}% vs XGB {stat_test['xgb_win_rate_pct']:.1f}%"
    )

    return {
        "variant": spec.variant,
        "notes": spec.notes,
        "features": spec.columns,
        "n_train": int(len(train)),
        "n_test": int(len(test)),
        "test_metrics": test_models,
        "cv5": cv_models,
        "statistical_comparison": stat_test,
        "feature_importance": importances,
    }


def run_hyperparameter_tuning(df: pd.DataFrame) -> dict:
    """Eksperimen tuning terukur (Proposal §1.6 #3): Default vs Tuned pada pre_arrival_strict."""
    print("\n=== HYPERPARAMETER TUNING (pre_arrival_strict, 5-Fold CV + Test) ===")
    train, test = within_period_split(df)
    X_tr, y_tr = build_matrix(train, PRE_STRICT_SPEC)
    X_te, y_te = build_matrix(test, PRE_STRICT_SPEC)
    X_tr, X_te = prepare(X_tr, PRE_STRICT_SPEC), prepare(X_te, PRE_STRICT_SPEC)
    y_te_np = y_te.to_numpy()

    candidates = {
        "lightgbm": [
            {
                "config": "Default (L2, n=100, lr=0.10, leaves=31)",
                "role": "baseline_default",
                "params": {"objective": "regression", "n_estimators": 100, "learning_rate": 0.1, "num_leaves": 31},
                "factory": lambda: lgb.LGBMRegressor(
                    objective="regression", n_estimators=100, learning_rate=0.1, num_leaves=31,
                    random_state=RANDOM_STATE, n_jobs=-1, verbose=-1,
                ),
            },
            {
                "config": "Tuned-A (L1, n=500, lr=0.05, leaves=31)",
                "role": "candidate",
                "params": {"objective": "regression_l1", "n_estimators": 500, "learning_rate": 0.05, "num_leaves": 31, "min_child_samples": 40},
                "factory": lambda: lgb.LGBMRegressor(
                    objective="regression_l1", metric="mae", n_estimators=500, learning_rate=0.05,
                    num_leaves=31, min_child_samples=40, subsample=0.85, subsample_freq=1,
                    colsample_bytree=0.85, random_state=RANDOM_STATE, n_jobs=-1, verbose=-1,
                ),
            },
            {
                "config": "Tuned-Prod (L1, n=900, lr=0.03, leaves=63)",
                "role": "selected",
                "params": {"objective": "regression_l1", "n_estimators": 900, "learning_rate": 0.03, "num_leaves": 63, "min_child_samples": 60, "reg_alpha": 0.1, "reg_lambda": 1.0},
                "factory": make_lgb,
            },
        ],
        "xgboost": [
            {
                "config": "Default (L2, n=100, lr=0.30, depth=6)",
                "role": "baseline_default",
                "params": {"objective": "reg:squarederror", "n_estimators": 100, "learning_rate": 0.3, "max_depth": 6},
                "factory": lambda: xgb.XGBRegressor(
                    objective="reg:squarederror", n_estimators=100, learning_rate=0.3, max_depth=6,
                    tree_method="hist", enable_categorical=True, random_state=RANDOM_STATE, n_jobs=-1,
                ),
            },
            {
                "config": "Tuned-A (L1, n=400, lr=0.05, depth=5)",
                "role": "candidate",
                "params": {"objective": "reg:absoluteerror", "n_estimators": 400, "learning_rate": 0.05, "max_depth": 5, "min_child_weight": 30},
                "factory": lambda: xgb.XGBRegressor(
                    objective="reg:absoluteerror", n_estimators=400, learning_rate=0.05, max_depth=5,
                    min_child_weight=30, subsample=0.85, colsample_bytree=0.85,
                    tree_method="hist", enable_categorical=True, random_state=RANDOM_STATE, n_jobs=-1,
                ),
            },
            {
                "config": "Tuned-Prod (L1, n=700, lr=0.04, depth=7)",
                "role": "selected",
                "params": {"objective": "reg:absoluteerror", "n_estimators": 700, "learning_rate": 0.04, "max_depth": 7, "min_child_weight": 40, "reg_alpha": 0.1, "reg_lambda": 1.0},
                "factory": make_xgb,
            },
        ],
    }

    out = {}
    for model_name, specs in candidates.items():
        rows = []
        for s in specs:
            cv = run_5fold_cv(X_tr, y_tr, s["factory"], folds=5)["summary"]
            t0 = time.perf_counter()
            m = s["factory"]()
            m.fit(X_tr, y_tr)
            fit_s = time.perf_counter() - t0
            te = calc_metrics(y_te_np, m.predict(X_te))
            te["fit_seconds"] = round(fit_s, 2)
            row = {
                "config": s["config"],
                "role": s["role"],
                "params": s["params"],
                "cv5_mae_mean": cv["mae_h_mean"],
                "cv5_mae_std": cv["mae_h_std"],
                "cv5_rmse_mean": cv["rmse_h_mean"],
                "cv5_rmse_std": cv["rmse_h_std"],
                "test_mae_h": te["mae_h"],
                "test_rmse_h": te["rmse_h"],
                "test_wape_pct": te["wape_pct"],
                "test_spearman_rho": te["spearman_rho"],
                "test_within_24h_pct": te["within_24h_pct"],
                "fit_seconds": te["fit_seconds"],
            }
            rows.append(row)
            print(
                f"  {model_name:<8} | {s['config']:<44} | CV5 MAE={row['cv5_mae_mean']:.2f}±{row['cv5_mae_std']:.2f} "
                f"| Test MAE={row['test_mae_h']:.2f} RMSE={row['test_rmse_h']:.2f}"
            )
        out[model_name] = rows
    return out


def _make_ridge_pipeline(spec: FeatureSpec):
    num_pipe = Pipeline([
        ("imp", SimpleImputer(strategy="median")),
        ("sc", StandardScaler()),
    ])
    cat_pipe = Pipeline([
        ("imp", SimpleImputer(strategy="most_frequent")),
        ("ohe", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
    ])
    pre = ColumnTransformer([
        ("num", num_pipe, spec.numeric),
        ("cat", cat_pipe, spec.categorical),
    ])
    return Pipeline([("pre", pre), ("reg", Ridge(alpha=1.0))])


def _make_rf_pipeline(spec: FeatureSpec):
    num_pipe = Pipeline([("imp", SimpleImputer(strategy="median"))])
    cat_pipe = Pipeline([
        ("imp", SimpleImputer(strategy="most_frequent")),
        ("ohe", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
    ])
    pre = ColumnTransformer([
        ("num", num_pipe, spec.numeric),
        ("cat", cat_pipe, spec.categorical),
    ])
    return Pipeline([
        ("pre", pre),
        ("reg", RandomForestRegressor(
            n_estimators=100, max_depth=16, min_samples_leaf=20, max_features=0.7,
            random_state=RANDOM_STATE, n_jobs=-1,
        )),
    ])


def _make_hgb():
    return HistGradientBoostingRegressor(
        loss="absolute_error",
        max_iter=300,
        learning_rate=0.05,
        max_leaf_nodes=63,
        min_samples_leaf=60,
        l2_regularization=1.0,
        categorical_features="from_dtype",
        random_state=RANDOM_STATE,
    )


def run_additional_baselines(df: pd.DataFrame, lgb_test_pred: np.ndarray) -> dict:
    """Evaluasi baseline literatur standar (Ridge, Random Forest, HistGBDT) pada split identik."""
    print("\n=== ADDITIONAL LITERATURE BASELINES (pre_arrival_strict) ===")
    train, test = within_period_split(df)
    X_tr, y_tr = build_matrix(train, PRE_STRICT_SPEC)
    X_te, y_te = build_matrix(test, PRE_STRICT_SPEC)
    X_tr_c, X_te_c = prepare(X_tr, PRE_STRICT_SPEC), prepare(X_te, PRE_STRICT_SPEC)
    y_te_np = y_te.to_numpy()
    err_lgb = np.abs(y_te_np - lgb_test_pred)

    specs = [
        ("ridge", "Ridge Regression (L2)", lambda: _make_ridge_pipeline(PRE_STRICT_SPEC), False),
        ("random_forest", "Random Forest (100 trees)", lambda: _make_rf_pipeline(PRE_STRICT_SPEC), False),
        ("hist_gbdt", "HistGradientBoosting (L1)", _make_hgb, True),
    ]
    out = {}
    for key, label, factory, use_cat in specs:
        Xtr_use = X_tr_c if use_cat else X_tr
        Xte_use = X_te_c if use_cat else X_te
        cv = run_5fold_cv(Xtr_use, y_tr, factory, folds=5)["summary"]
        t0 = time.perf_counter()
        m = factory()
        m.fit(Xtr_use, y_tr)
        fit_s = time.perf_counter() - t0
        pred = np.clip(m.predict(Xte_use), 0.5, None)
        tm = calc_metrics(y_te_np, pred)
        tm["fit_seconds"] = round(fit_s, 2)
        err_m = np.abs(y_te_np - pred)
        stat, pval = wilcoxon(err_lgb, err_m, alternative="two-sided")
        out[key] = {
            "label": label,
            "test_metrics": tm,
            "cv5_summary": cv,
            "wilcoxon_vs_lgb": {
                "p_value": float(pval),
                "delta_mae_lgb_minus_other_h": round(float(mean_absolute_error(y_te_np, lgb_test_pred) - tm["mae_h"]), 3),
                "lgb_win_rate_pct": round(float(np.mean(err_lgb < err_m) * 100), 2),
            },
        }
        print(
            f"  {label:<28} RMSE={tm['rmse_h']:>6.2f} MAE={tm['mae_h']:>6.2f} WAPE={tm['wape_pct']:>5.1f}% "
            f"rho={tm['spearman_rho']:.4f} CV5={cv['mae_h_mean']:.2f}±{cv['mae_h_std']:.2f} "
            f"(p vs LGB={pval:.2e}, {fit_s:.2f}s)"
        )
    return out


def run_shap_and_buckets(df: pd.DataFrame) -> tuple[dict, list[dict]]:
    """Analisis SHAP (TreeExplainer) & analisis galat per bucket durasi pada LightGBM & XGBoost."""
    print("\n=== SHAP EXPLAINABILITY & BUCKET ERROR ANALYSIS (pre_arrival_strict) ===")
    train, test = within_period_split(df)
    X_tr, y_tr = build_matrix(train, PRE_STRICT_SPEC)
    X_te, y_te = build_matrix(test, PRE_STRICT_SPEC)
    X_tr, X_te = prepare(X_tr, PRE_STRICT_SPEC), prepare(X_te, PRE_STRICT_SPEC)
    y_te_np = y_te.to_numpy()

    lgb_m = make_lgb()
    lgb_m.fit(X_tr, y_tr)
    pred_lgb = np.clip(lgb_m.predict(X_te), 0.5, None)

    xgb_m = make_xgb()
    xgb_m.fit(X_tr, y_tr)
    pred_xgb = np.clip(xgb_m.predict(X_te), 0.5, None)

    # Exact TreeSHAP via LightGBM C++ pred_contrib (identik secara matematis dgn shap.TreeExplainer)
    rng = np.random.default_rng(RANDOM_STATE)
    n_shap = min(2000, len(X_te))
    idx = np.sort(rng.choice(len(X_te), size=n_shap, replace=False))
    X_shap = X_te.iloc[idx].copy()
    contrib = np.asarray(lgb_m.predict(X_shap, pred_contrib=True), dtype=float)
    sv = contrib[:, :-1]
    expected_val = float(contrib[0, -1])
    mean_abs = np.mean(np.abs(sv), axis=0)
    total_shap = float(mean_abs.sum()) or 1.0

    shap_rows = []
    for i, col in enumerate(PRE_STRICT_SPEC.columns):
        vals = X_shap[col]
        if str(vals.dtype) == "category":
            codes = vals.cat.codes.to_numpy(dtype=float)
            dir_rho = float(spearmanr(codes, sv[:, i]).statistic) if len(np.unique(codes)) > 1 else 0.0
        else:
            arr = pd.to_numeric(vals, errors="coerce").to_numpy(dtype=float)
            mask = ~np.isnan(arr)
            dir_rho = float(spearmanr(arr[mask], sv[mask, i]).statistic) if mask.sum() > 2 and np.std(arr[mask]) > 0 else 0.0
        shap_rows.append({
            "feature": col,
            "mean_abs_shap_h": round(float(mean_abs[i]), 3),
            "importance_pct": round(float(mean_abs[i] / total_shap * 100), 2),
            "spearman_feature_vs_shap": round(dir_rho if not np.isnan(dir_rho) else 0.0, 4),
        })
    shap_rows.sort(key=lambda r: r["mean_abs_shap_h"], reverse=True)
    for r in shap_rows:
        print(f"  SHAP {r['feature']:<20} mean|SHAP|={r['mean_abs_shap_h']:>6.3f} h ({r['importance_pct']:>5.1f}%) rho={r['spearman_feature_vs_shap']:+.3f}")

    # Simpan matriks SHAP untuk visualisasi beeswarm di skrip gambar
    X_num_plot = np.column_stack([
        X_shap[c].cat.codes.to_numpy(dtype=float) if str(X_shap[c].dtype) == "category"
        else pd.to_numeric(X_shap[c], errors="coerce").to_numpy(dtype=float)
        for c in PRE_STRICT_SPEC.columns
    ])
    np.savez_compressed(
        ARTIFACTS / "shap_pre_arrival_strict.npz",
        features=np.array(PRE_STRICT_SPEC.columns),
        shap_values=sv,
        feature_values=X_num_plot,
        y_true=y_te_np[idx],
        y_pred=pred_lgb[idx],
    )

    # Error-by-bucket detail (LightGBM, XGBoost, dan residual)
    bins = pd.cut(pd.Series(y_te_np), bins=DWELL_BINS, labels=DWELL_LABELS)
    bdf = pd.DataFrame({
        "bucket": bins,
        "y": y_te_np,
        "lgb": pred_lgb,
        "xgb": pred_xgb,
        "abs_err_lgb": np.abs(y_te_np - pred_lgb),
        "abs_err_xgb": np.abs(y_te_np - pred_xgb),
        "bias_lgb": pred_lgb - y_te_np,
    })
    bucket_rows = []
    for label, g in bdf.groupby("bucket", observed=True):
        bucket_rows.append({
            "bucket": str(label),
            "n": int(len(g)),
            "share_pct": round(len(g) / len(bdf) * 100, 2),
            "true_median_h": round(float(g["y"].median()), 1),
            "lgb_pred_median_h": round(float(g["lgb"].median()), 1),
            "xgb_pred_median_h": round(float(g["xgb"].median()), 1),
            "lgb_mae_h": round(float(g["abs_err_lgb"].mean()), 2),
            "xgb_mae_h": round(float(g["abs_err_xgb"].mean()), 2),
            "lgb_median_bias_h": round(float(g["bias_lgb"].median()), 2),
        })
    return {
        "n_sample": int(n_shap),
        "expected_value_h": round(expected_val, 3),
        "features": shap_rows,
    }, bucket_rows


def run_regime_validation() -> dict:
    """Analisis pergeseran rezim (Jun-Sep) & perbandingan split kronologis vs within-period."""
    print("\n=== REGIME SHIFT & TEMPORAL SPLIT VALIDATION ===")
    all_df = clock_features(load_cases(start=None))
    monthly = []
    for m, g in all_df.groupby("arrival_month", observed=True):
        monthly.append({
            "month": int(m),
            "n": int(len(g)),
            "median_h": round(float(g[TARGET].median()), 2),
            "q25_h": round(float(g[TARGET].quantile(0.25)), 2),
            "q75_h": round(float(g[TARGET].quantile(0.75)), 2),
            "p90_h": round(float(g[TARGET].quantile(0.90)), 2),
        })

    # 1. Cross-regime chronological split (Jun-Jul-Aug train -> Sep test on full 78.594 cases)
    tr_cross = all_df[all_df["arrival_month"] < 9].copy()
    te_cross = all_df[all_df["arrival_month"] == 9].copy()
    Xtr1, ytr1 = build_matrix(tr_cross, PRE_STRICT_SPEC)
    Xte1, yte1 = build_matrix(te_cross, PRE_STRICT_SPEC)
    m1 = make_lgb()
    m1.fit(prepare(Xtr1, PRE_STRICT_SPEC), ytr1)
    met_cross = calc_metrics(yte1.to_numpy(), m1.predict(prepare(Xte1, PRE_STRICT_SPEC)))

    # 2. Within-stable chronological split (Aug-Sep first 80% -> last 20% strictly ordered by ATB)
    stable = all_df[all_df["ts_vessel_atb"] >= pd.Timestamp(REGIME_END)].copy()
    tr_t, te_t = time_based_split(stable, train_frac=0.80)
    Xtr2, ytr2 = build_matrix(tr_t, PRE_STRICT_SPEC)
    Xte2, yte2 = build_matrix(te_t, PRE_STRICT_SPEC)
    m2 = make_lgb()
    m2.fit(prepare(Xtr2, PRE_STRICT_SPEC), ytr2)
    met_time_stable = calc_metrics(yte2.to_numpy(), m2.predict(prepare(Xte2, PRE_STRICT_SPEC)))

    # 3. Within-period stratified 80/20 (Aug-Sep, produksi)
    tr_w, te_w = within_period_split(stable, train_frac=0.80)
    Xtr3, ytr3 = build_matrix(tr_w, PRE_STRICT_SPEC)
    Xte3, yte3 = build_matrix(te_w, PRE_STRICT_SPEC)
    m3 = make_lgb()
    m3.fit(prepare(Xtr3, PRE_STRICT_SPEC), ytr3)
    met_within = calc_metrics(yte3.to_numpy(), m3.predict(prepare(Xte3, PRE_STRICT_SPEC)))

    print(f"  Cross-regime (Jun-Agu -> Sep, n_te={len(te_cross):,}): MAE={met_cross['mae_h']:.2f}h rho={met_cross['spearman_rho']:.4f}")
    print(f"  Chrono stable (Agu-Sep 80/20, n_te={len(te_t):,}): MAE={met_time_stable['mae_h']:.2f}h rho={met_time_stable['spearman_rho']:.4f}")
    print(f"  Within-period (Agu-Sep 80/20, n_te={len(te_w):,}): MAE={met_within['mae_h']:.2f}h rho={met_within['spearman_rho']:.4f}")

    return {
        "monthly_global_iqr": monthly,
        "split_comparison": {
            "cross_regime_jun_aug_to_sep": {"n_train": int(len(tr_cross)), "n_test": int(len(te_cross)), "metrics": met_cross},
            "chronological_stable_80_20": {"n_train": int(len(tr_t)), "n_test": int(len(te_t)), "metrics": met_time_stable},
            "within_period_stable_80_20": {"n_train": int(len(tr_w)), "n_test": int(len(te_w)), "metrics": met_within},
        },
    }


def main() -> None:
    df = clock_features(load_cases(start=REGIME_END))
    print(f"Dataset stabil: {len(df):,} kontainer ({df['ts_vessel_atb'].min().date()}..{df['ts_vessel_atb'].max().date()})")

    variants = {}
    for spec in (PRE_STRICT_SPEC, PRE_SPEC, POST_SPEC):
        variants[spec.variant] = evaluate_variant(df, spec)

    tuning = run_hyperparameter_tuning(df)

    # Rekonstruksi prediksi test LightGBM untuk Wilcoxon terhadap baseline tambahan
    tr_s, te_s = within_period_split(df)
    X_trs, y_trs = build_matrix(tr_s, PRE_STRICT_SPEC)
    X_tes, _ = build_matrix(te_s, PRE_STRICT_SPEC)
    lgb_ref = make_lgb()
    lgb_ref.fit(prepare(X_trs, PRE_STRICT_SPEC), y_trs)
    lgb_pred_ref = np.clip(lgb_ref.predict(prepare(X_tes, PRE_STRICT_SPEC)), 0.5, None)

    additional_baselines = run_additional_baselines(df, lgb_pred_ref)
    shap_analysis, bucket_error = run_shap_and_buckets(df)
    regime_validation = run_regime_validation()

    report = {
        "generated_at": pd.Timestamp.now().isoformat(),
        "split_mode": "within_period_80_20",
        "cv_folds": 5,
        "data_window": {
            "start": str(df["ts_vessel_atb"].min().date()),
            "end": str(df["ts_vessel_atb"].max().date()),
            "n_cases": int(len(df)),
        },
        "variants": variants,
        "hyperparameter_tuning": tuning,
        "additional_baselines": additional_baselines,
        "shap_analysis": shap_analysis,
        "bucket_error_analysis": bucket_error,
        "regime_validation": regime_validation,
    }
    out_path = ARTIFACTS / "model_comparison.json"
    out_path.write_text(json.dumps(report, indent=2))
    print(f"\nSaved -> {out_path}")


if __name__ == "__main__":
    main()
