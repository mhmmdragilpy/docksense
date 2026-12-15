"""Kontribusi tiap keputusan preprocessing terhadap metrik (dekomposisi bertahap).

Menggunakan jendela periode stabil (ATB >= 2021-08-01, DRY 20/40 ft) untuk memisahkan
secara jujur dampak:
  A0. Pra-IQR murni (DISCHARGE->TRUCK_OUT, tanpa pemangkasan outlier IQR sama sekali)
  A.  Definisi BPS (STACK->TRUCK_OUT) + Global IQR (<= 227,67 jam dari ETL Jun-Sep)
  B.  Target produksi (DISCHARGE->TRUCK_OUT) + Global IQR (<= 227,67 jam; n = 52.241)
  C.  Target produksi + Local Window IQR (Agu-Sep <= 165,41 jam; n = 50.354)

Jalankan: .\\.venv\\Scripts\\python.exe sensitivity.py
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
MAX_DWELL_HOURS = 60 * 24


def load_global_iqr() -> pd.DataFrame:
    df = pd.read_parquet(PROCESSED / "cases_wide.parquet")
    df["ts_vessel_atb"] = pd.to_datetime(df["ts_vessel_atb"], errors="coerce")
    return df


def build_pre_iqr_aug_sep() -> pd.DataFrame:
    """Rekonstruksi himpunan pra-IQR murni (DRY 20/40, 0 < dwell < 60 hari, ATB >= 2021-08-01)
    langsung dari events.parquet (yang menyimpan seluruh 952.015 baris sebelum filter IQR)."""
    ev = pd.read_parquet(
        PROCESSED / "events.parquet",
        columns=["case_id", "activity", "start_ts", "ctr_size", "ctr_type_raw", "gross_ton", "JOB_DEL_DOCTYPE", "YARD_BLOCK"],
    )
    ev["activity"] = ev["activity"].astype(str).str.upper()
    core = ev[ev["activity"].isin(["BAPLIE", "VESSEL_ATB", "DISCHARGE", "STACK", "TRUCK_OUT"])]
    piv = core.groupby(["case_id", "activity"], sort=False)["start_ts"].min().unstack()
    attrs = ev.groupby("case_id", sort=False)[["ctr_size", "ctr_type_raw", "gross_ton", "JOB_DEL_DOCTYPE", "YARD_BLOCK"]].first()
    df = piv.join(attrs, how="outer").reset_index()
    df["dwell_hours"] = (df["TRUCK_OUT"] - df["DISCHARGE"]).dt.total_seconds() / 3600.0
    df["dwell_stack_hours"] = (df["TRUCK_OUT"] - df["STACK"]).dt.total_seconds() / 3600.0
    df["lead_baplie_atb_h"] = (df["VESSEL_ATB"] - df["BAPLIE"]).dt.total_seconds() / 3600.0
    df["ts_vessel_atb"] = pd.to_datetime(df["VESSEL_ATB"], errors="coerce")
    df["arrival_month"] = df["ts_vessel_atb"].dt.month
    df["arrival_dow"] = df["ts_vessel_atb"].dt.day_of_week
    df["baplie_hour"] = pd.to_datetime(df["BAPLIE"], errors="coerce").dt.hour
    df = df.rename(columns={
        "ctr_type_raw": "ctr_type",
        "JOB_DEL_DOCTYPE": "job_del_doctype",
        "YARD_BLOCK": "yard_block",
    })
    df = df[
        df["dwell_hours"].notna()
        & (df["dwell_hours"] >= 0)
        & (df["dwell_hours"] <= MAX_DWELL_HOURS)
        & (df["ctr_type"] == "DRY")
        & (df["ctr_size"].isin([20, 40]))
    ].copy()
    return df


def prep(df: pd.DataFrame, target: str, local_iqr: bool) -> tuple[pd.DataFrame, float | None]:
    d = df[df[target].notna() & (df[target] > 0)].copy()
    d["dwell_hours"] = d[target].clip(lower=0.5)
    d = d[d["ts_vessel_atb"] >= pd.Timestamp(REGIME_END)].copy()
    upper_bound = None
    if local_iqr:
        q1, q3 = d["dwell_hours"].quantile([0.25, 0.75])
        span = q3 - q1
        upper_bound = round(float(q3 + 1.5 * span), 2)
        d = d[(d["dwell_hours"] >= max(q1 - 1.5 * span, 0.5)) & (d["dwell_hours"] <= q3 + 1.5 * span)]
    d["ctr_size"] = pd.to_numeric(d["ctr_size"], errors="coerce").astype("float64")
    d["gross_ton"] = pd.to_numeric(d["gross_ton"], errors="coerce")
    for c in ["ctr_type", "job_del_doctype", "yard_block"]:
        d[c] = d[c].astype("string").fillna("UNKNOWN").astype("category")
    for c in ["lead_baplie_atb_h", "baplie_hour", "arrival_month", "arrival_dow"]:
        d[c] = pd.to_numeric(d[c], errors="coerce").astype("float64")
    return clock_features(d), upper_bound


def main() -> None:
    pre_iqr = build_pre_iqr_aug_sep()
    global_iqr = load_global_iqr()
    scope_global = global_iqr[(global_iqr["ctr_type"] == "DRY") & (global_iqr["ctr_size"].isin([20, 40]))]

    scenarios = [
        ("A0. Pra-IQR murni: DISCHARGE->TRUCK_OUT, tanpa IQR", pre_iqr, "dwell_hours", "none", False, None),
        ("A. Target BPS: STACK->TRUCK_OUT + Global IQR (<=227.67h)", scope_global, "dwell_stack_hours", "global_iqr", False, 227.67),
        ("B. Target produksi: DISCHARGE->TRUCK_OUT + Global IQR (<=227.67h)", scope_global, "dwell_hours", "global_iqr", False, 227.67),
        ("C. Target produksi + Local Window IQR (Agu-Sep)", scope_global, "dwell_hours", "local_window_iqr", True, None),
    ]

    rows = []
    for name, src_df, target, iqr_mode, do_local, known_upper in scenarios:
        df, local_upper = prep(src_df, target, do_local)
        train, test = within_period_split(df)
        Xtr, ytr = build_matrix(train, PRE_STRICT_SPEC)
        Xte, yte = build_matrix(test, PRE_STRICT_SPEC)
        Xtr, Xte = prepare(Xtr, PRE_STRICT_SPEC), prepare(Xte, PRE_STRICT_SPEC)
        model = make_lgb()
        model.fit(Xtr, ytr)
        pred = np.clip(model.predict(Xte), 0.5, None)
        base = np.full(len(yte), float(np.median(ytr)))
        wape = float(np.abs(yte.to_numpy() - pred).sum() / np.clip(np.abs(yte.to_numpy()).sum(), 1e-6, None) * 100)
        rows.append({
            "skenario": name,
            "target": target,
            "iqr_mode": iqr_mode,
            "iqr": iqr_mode != "none",
            "upper_bound_h": local_upper if local_upper is not None else known_upper,
            "n_total": int(len(df)),
            "n_train": int(len(train)),
            "n_test": int(len(test)),
            "dwell_median_h": round(float(yte.median()), 2),
            "rmse_h": round(float(np.sqrt(mean_squared_error(yte, pred))), 2),
            "mae_h": round(float(mean_absolute_error(yte, pred)), 2),
            "wape_pct": round(wape, 2),
            "spearman_rho": round(float(spearmanr(yte, pred).statistic), 4),
            "mae_baseline_h": round(float(mean_absolute_error(yte, base)), 2),
            "within_24h_pct": round(float(np.mean(np.abs(yte.to_numpy() - pred) <= 24) * 100), 2),
        })
        r = rows[-1]
        print(
            f"{name:<66} n={r['n_total']:>6} RMSE={r['rmse_h']:>6.2f} MAE={r['mae_h']:>6.2f} "
            f"rho={r['spearman_rho']:.4f} ±24h={r['within_24h_pct']:>5.1f}%"
        )

    (ARTIFACTS / "sensitivity.json").write_text(json.dumps(rows, indent=2))
    print("\nSaved -> artifacts/sensitivity.json")


if __name__ == "__main__":
    main()
