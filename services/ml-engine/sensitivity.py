"""Kontribusi tiap keputusan preprocessing terhadap metrik (dekomposisi bertahap).

Menggunakan SET data yang sama (periode stabil + DRY 20/40) agar perbandingan adil.
Hanya TARGET dan FILTER IQR yang divariasikan.

Jalankan: python sensitivity.py
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.stats import spearmanr
from sklearn.metrics import mean_absolute_error, mean_squared_error

from features import PRE_STRICT_SPEC, PROCESSED, REGIME_END, build_matrix, clock_features, within_period_split
from train import make_lgb, prepare

ML_ROOT = Path(__file__).resolve().parent
ARTIFACTS = ML_ROOT / "artifacts"


def load_raw() -> pd.DataFrame:
    df = pd.read_parquet(PROCESSED / "cases_wide.parquet")
    df["ts_vessel_atb"] = pd.to_datetime(df["ts_vessel_atb"], errors="coerce")
    return df


def prep(df: pd.DataFrame, target: str, iqr: bool) -> pd.DataFrame:
    d = df[df[target].notna() & (df[target] > 0)].copy()
    d["dwell_hours"] = d[target].clip(lower=0.5)
    d = d[d["ts_vessel_atb"] >= pd.Timestamp(REGIME_END)]
    if iqr:
        q1, q3 = d["dwell_hours"].quantile([0.25, 0.75])
        span = q3 - q1
        d = d[(d["dwell_hours"] >= max(q1 - 1.5 * span, 0.5)) & (d["dwell_hours"] <= q3 + 1.5 * span)]
    d["ctr_size"] = pd.to_numeric(d["ctr_size"], errors="coerce").astype("float64")
    d["gross_ton"] = pd.to_numeric(d["gross_ton"], errors="coerce")
    for c in ["ctr_type", "job_del_doctype", "yard_block"]:
        d[c] = d[c].astype("string").fillna("UNKNOWN").astype("category")
    for c in ["lead_baplie_atb_h", "baplie_hour", "arrival_month", "arrival_dow"]:
        d[c] = pd.to_numeric(d[c], errors="coerce").astype("float64")
    return clock_features(d)


SCENARIOS = [
    ("A. baseline: STACK->TRUCK_OUT, tanpa IQR", "dwell_stack_hours", False),
    ("B. target proposal: DISCHARGE->TRUCK_OUT, tanpa IQR", "dwell_hours", False),
    ("C. final: DISCHARGE->TRUCK_OUT + IQR (proposal §3.4)", "dwell_hours", True),
]


def main() -> None:
    raw = load_raw()
    scope = raw[(raw["ctr_type"] == "DRY") & (raw["ctr_size"].isin([20, 40]))]
    rows = []
    for name, target, iqr in SCENARIOS:
        df = prep(scope, target, iqr)
        train, test = within_period_split(df)
        Xtr, ytr = build_matrix(train, PRE_STRICT_SPEC)
        Xte, yte = build_matrix(test, PRE_STRICT_SPEC)
        Xtr, Xte = prepare(Xtr, PRE_STRICT_SPEC), prepare(Xte, PRE_STRICT_SPEC)
        model = make_lgb()
        model.fit(Xtr, ytr)
        pred = np.clip(model.predict(Xte), 0.5, None)
        base = np.full(len(yte), float(np.median(ytr)))
        rows.append({
            "skenario": name,
            "target": target,
            "iqr": iqr,
            "n_train": int(len(train)),
            "n_test": int(len(test)),
            "dwell_median_h": round(float(yte.median()), 2),
            "rmse_h": round(float(np.sqrt(mean_squared_error(yte, pred))), 2),
            "mae_h": round(float(mean_absolute_error(yte, pred)), 2),
            "spearman_rho": round(float(spearmanr(yte, pred).statistic), 4),
            "mae_baseline_h": round(float(mean_absolute_error(yte, base)), 2),
            "within_24h_pct": round(float(np.mean(np.abs(yte.to_numpy() - pred) <= 24) * 100), 2),
        })
        r = rows[-1]
        print(f"{name:<56} n={r['n_test']:>6} RMSE={r['rmse_h']:>6.2f} MAE={r['mae_h']:>6.2f} "
              f"rho={r['spearman_rho']:.3f} ±24h={r['within_24h_pct']:>5.1f}%")

    if len(rows) >= 2:
        d1 = rows[0]["mae_h"] - rows[1]["mae_h"]
        d2 = rows[1]["mae_h"] - rows[2]["mae_h"]
        print(f"\nDampak target discharge->truckout : MAE {-d1:+.2f} h ({rows[1]['mae_h']:.2f} vs {rows[0]['mae_h']:.2f})")
        print(f"Dampak filter IQR (proposal §3.4) : MAE {-d2:+.2f} h ({rows[2]['mae_h']:.2f} vs {rows[1]['mae_h']:.2f})")

    (ARTIFACTS / "sensitivity.json").write_text(json.dumps(rows, indent=2))
    print("\nSaved -> artifacts/sensitivity.json")


if __name__ == "__main__":
    main()
