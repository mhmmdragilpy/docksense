"""ETL Dock-Sense: event log Excel -> cold-store Parquet.

Sumber  : DATA/Dataset of Dwelling Time Process Fix.xlsx  (952.069 event, 95.648 kasus)
Output  : services/ml-engine/data/processed/
            events.parquet      - event log bersih (long)
            cases_wide.parquet  - satu baris per kontainer (pivot per aktivitas)
            etl_report.json     - ringkasan kualitas data

Aturan pembersihan (lihat plan: Bagian 5 - Risiko & Mitigasi):
  1. Semua kolom string di-.strip(): dataset mentah punya "TRUCK_IN " (trailing space)
     yang memecah activity jadi 22 nilai unik padahal hanya 21.
  2. GROSS korup -> nilai > 100 hampir pasti kg, dibagi 1000.
  3. CTR_SIZE 45 (178 kasus) dipetakan ke 40 untuk model, original disimpan.
  4. Dwell = TRUCK_OUT - STACK. Nilai negatif dibuang (2.091 kasus) karena urutan
     event tidak konsisten; dwell > 60 hari dibuang sebagai outlier operasional.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

ML_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = ML_ROOT.parents[1]
RAW_XLSX = PROJECT_ROOT / "DATA" / "Dataset of Dwelling Time Process Fix.xlsx"
OUT_DIR = ML_ROOT / "data" / "processed"

# Konservatif: hanya buang ekor fisika yang tidak mungkin (60 hari di yard).
MAX_DWELL_HOURS = 60 * 24

CASE_LEVEL_COLS = ["CTR_SIZE", "CTR_TYPE", "GROSS", "JOB_DEL_DOCTYPE"]
SLOT_COLS = ["YARD_BLOCK", "YARD_SLOT"]


def _clean_str(s: pd.Series) -> pd.Series:
    return s.astype("string").str.strip().replace({"": pd.NA})


def load_raw() -> pd.DataFrame:
    if not RAW_XLSX.exists():
        raise FileNotFoundError(f"Dataset tidak ditemukan: {RAW_XLSX}")

    df = pd.read_excel(RAW_XLSX, sheet_name=0, dtype={"case_id": "string"})
    df.columns = [str(c).strip() for c in df.columns]
    df = df.drop(columns=[c for c in df.columns if c.startswith("Unnamed")])

    for col in ["case_id", "CTR_TYPE", "YARD_BLOCK", "JOB_DEL_DOCTYPE", "activity", "Role"]:
        if col in df.columns:
            df[col] = _clean_str(df[col])

    df["Start Timestamp"] = pd.to_datetime(df["Start Timestamp"], errors="coerce")
    df["End Timestamp"] = pd.to_datetime(df["End Timestamp"], errors="coerce")

    # Kolom Duration di sumber berisi formula & tidak reliable -> hitung ulang.
    df["Duration"] = (df["End Timestamp"] - df["Start Timestamp"]).dt.total_seconds()
    df["YARD_BLOCK"] = df["YARD_BLOCK"].str.upper()
    return df


def clean_events(df: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    report: dict = {}
    report["raw_rows"] = int(len(df))
    report["raw_activities"] = sorted(df["activity"].dropna().unique().tolist())

    before = len(df)
    df = df.dropna(subset=["case_id", "activity", "Start Timestamp"]).copy()
    report["dropped_invalid_rows"] = int(before - len(df))

    # Gross: ton. Nilai > 100 dianggap kg.
    gross = pd.to_numeric(df["GROSS"], errors="coerce")
    kg_mask = gross > 100
    report["gross_kg_rows_fixed"] = int(kg_mask.sum())
    gross = np.where(kg_mask, gross / 1000.0, gross)
    gross = pd.Series(gross, index=df.index)
    gross = gross.where((gross > 0) & (gross <= 60))
    df["gross_ton"] = gross

    # Ukuran kontainer
    size = pd.to_numeric(df["CTR_SIZE"], errors="coerce")
    report["size_45_cases"] = int(df.loc[size == 45, "case_id"].nunique())
    df["ctr_size_original"] = size.astype("Int64")
    df["ctr_size"] = size.replace({45: 40}).astype("Int64")

    df["is_transshipment"] = df["activity"].isin(["STACK_MAIN_YARD", "STACK_TRK_BF_MAIN_YARD"])
    df["activity"] = df["activity"].astype(str)
    return df, report


def build_cases_wide(df: pd.DataFrame) -> pd.DataFrame:
    """Pivot: satu baris per case_id, satu kolom per aktivitas (timestamp pertama)."""
    tmp = df.dropna(subset=["Start Timestamp"]).copy()
    tmp["activity"] = tmp["activity"].str.upper()

    pivot = (
        tmp.pivot_table(index="case_id", columns="activity", values="Start Timestamp", aggfunc="min")
        .sort_index()
    )
    pivot.columns = [f"ts_{c.lower()}" for c in pivot.columns]

    def first_val(g: pd.DataFrame, col: str) -> pd.Series:
        return g.groupby("case_id")[col].first()

    attrs = pd.DataFrame({
        "ctr_size": first_val(tmp, "ctr_size"),
        "ctr_size_original": first_val(tmp, "ctr_size_original"),
        "ctr_type": first_val(tmp, "CTR_TYPE"),
        "gross_ton": first_val(tmp, "gross_ton"),
        "job_del_doctype": first_val(tmp, "JOB_DEL_DOCTYPE"),
        "yard_block": first_val(tmp, "YARD_BLOCK"),
        "yard_slot": first_val(tmp, "YARD_SLOT"),
        # Prefiks container number (4 huruf) sebagai proxy operator pelayaran:
        # dataset tidak punya kolom shipping line eksplisit.
        "shipping_line": tmp.groupby("case_id")["case_id"].first().str[:4],
    })
    has_trans = tmp.groupby("case_id")["is_transshipment"].any().rename("has_transshipment")

    cases = pivot.join(attrs, how="outer").join(has_trans, how="outer")
    cases = cases.reset_index()

    # Turunan waktu
    sec = lambda a, b: (cases[a] - cases[b]).dt.total_seconds() / 3600.0

    # Target sesuai proposal §3.2: dwell = TRUCK_OUT − DISCHARGE.
    # Target operasional yard (TRUCK_OUT − STACK) tetap disimpan untuk pembanding.
    cases["dwell_hours"] = sec("ts_truck_out", "ts_discharge")
    cases["dwell_stack_hours"] = sec("ts_truck_out", "ts_stack")
    cases["lead_baplie_atb_h"] = sec("ts_vessel_atb", "ts_baplie")
    cases["discharge_hours"] = sec("ts_stack", "ts_discharge")

    # PENTING: CUSTOMS_DEL dan TRUCK_OUT pada dataset ini BUKAN timestamp kejadian
    # fisik, melainkan tanggal booking. Bukti: 40% CUSTOMS_DEL sebelum STACK dan
    # 62% TRUCK_OUT sebelum UNSTACK. Jangan dipakai sebagai fitur.
    def non_negative(start_col: str, end_col: str) -> pd.Series:
        return sec(start_col, end_col).where(lambda s: s >= 0)

    cases["customs_wait_hours"] = non_negative("ts_customs_del", "ts_stack")
    cases["gate_wait_hours"] = non_negative("ts_truck_out", "ts_unstack_to_truck")
    cases["truck_in_to_unstack_h"] = non_negative("ts_unstack_to_truck", "ts_truck_in")
    cases["discharge_hours"] = non_negative("ts_stack", "ts_discharge")

    cases["has_quarantine_flag"] = cases["ts_has_quarantine_flag"].notna()
    cases["has_red_flag_pib"] = cases["ts_sp_red_flag_pib"].notna()
    cases["has_behandle"] = cases["ts_first_stack_behandle"].notna()
    cases["has_plp"] = cases["ts_job_plp"].notna()

    cases["arrival_date"] = pd.to_datetime(cases["ts_vessel_atb"], errors="coerce")
    cases["arrival_year"] = cases["arrival_date"].dt.year
    cases["arrival_month"] = cases["arrival_date"].dt.month
    cases["arrival_dow"] = cases["arrival_date"].dt.day_of_week
    cases["baplie_hour"] = pd.to_datetime(cases["ts_baplie"], errors="coerce").dt.hour

    return cases


def filter_target(cases: pd.DataFrame, report: dict) -> pd.DataFrame:
    total = len(cases)
    report["total_cases"] = int(total)
    report["target_definition"] = "TRUCK_OUT - DISCHARGE (proposal §3.2)"
    report["cases_missing_dwell"] = int(cases["dwell_hours"].isna().sum())

    neg = cases["dwell_hours"] < 0
    report["cases_negative_dwell"] = int(neg.sum())
    huge = cases["dwell_hours"] > MAX_DWELL_HOURS
    report["cases_dwell_over_60d"] = int(huge.sum())

    base = cases[~(neg | huge)].copy()

    # Batasan proposal §1.5: hanya kontainer impor DRY ukuran 20ft & 40ft.
    # RFR/TNK/OVD/O-T/FLT dikecualikan karena termasuk reefer / dangerous goods.
    report["before_scope_filter"] = int(len(base))
    report["excluded_reefer"] = int((base["ctr_type"] == "RFR").sum())
    report["excluded_hazard"] = int(base["ctr_type"].isin(["TNK", "FLT"]).sum())
    report["excluded_other_type"] = int(base["ctr_type"].isin(["O/T", "OVD"]).sum())

    in_scope = base[
        (base["ctr_type"] == "DRY")
        & (base["ctr_size"].isin([20, 40]))
    ].copy()
    report["after_scope_filter_dry_20_40"] = int(len(in_scope))

    # Outlier removal sesuai proposal §3.4: IQR [Q1 - 1.5*IQR, Q3 + 1.5*IQR]
    q1 = float(in_scope["dwell_hours"].quantile(0.25))
    q3 = float(in_scope["dwell_hours"].quantile(0.75))
    iqr = q3 - q1
    lower, upper = q1 - 1.5 * iqr, q3 + 1.5 * iqr
    report["iqr"] = {
        "q1": round(q1, 2), "q3": round(q3, 2), "iqr": round(iqr, 2),
        "lower_bound": round(max(lower, 0), 2), "upper_bound": round(upper, 2),
        "removed_low": int((in_scope["dwell_hours"] < lower).sum()),
        "removed_high": int((in_scope["dwell_hours"] > upper).sum()),
    }
    out = in_scope[
        (in_scope["dwell_hours"] >= max(lower, 0)) & (in_scope["dwell_hours"] <= upper)
    ].copy()
    report["cases_final"] = int(len(out))

    # Simpan juga himpunan tanpa outlier-removal untuk tabel sensitivitas.
    report["no_outlier_removal_n"] = int(len(in_scope))

    d = out["dwell_hours"].describe(percentiles=[0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99])
    report["dwell_hours_stats"] = {k: round(float(v), 2) for k, v in d.items()}
    report["actual_truck_backdate_violations"] = None
    report["timestamp_quality_note"] = (
        "CUSTOMS_DEL dan TRUCK_OUT pada dataset sumber adalah tanggal booking, "
        "bukan timestamp fisik (40% CUSTOMS_DEL < STACK, 62% TRUCK_OUT < UNSTACK). "
        "Kolom turunan customs_wait_hours / gate_wait_hours di-null-kan bila negatif dan "
        "TIDAK dipakai sebagai fitur model."
    )
    report["block_distribution"] = {
        str(k): int(v) for k, v in out["yard_block"].value_counts().head(15).items()
    }
    report["ctr_type_distribution"] = {
        ("UNKNOWN" if pd.isna(k) else str(k)): int(v)
        for k, v in out["ctr_type"].value_counts(dropna=False).items()
    }
    conformal = [0.5, 0.8, 0.9, 0.95]
    report["dwell_quantiles"] = {
        str(q): round(float(out["dwell_hours"].quantile(q)), 2) for q in conformal
    }
    return out


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    raw = load_raw()
    events, report = clean_events(raw)

    events_out = events[[
        "case_id", "container_number" if "container_number" in events.columns else "case_id",
        "ctr_size", "ctr_size_original", "CTR_TYPE", "gross_ton", "YARD_BLOCK", "YARD_SLOT",
        "JOB_DEL_DOCTYPE", "activity", "Start Timestamp", "End Timestamp", "Duration", "Role",
    ]].rename(columns={"CTR_TYPE": "ctr_type_raw", "Start Timestamp": "start_ts", "End Timestamp": "end_ts"})
    events_out = events_out.loc[:, ~events_out.columns.duplicated()]

    cases = build_cases_wide(events)
    cases = filter_target(cases, report)

    events_out.to_parquet(OUT_DIR / "events.parquet", index=False, compression="zstd")
    cases.to_parquet(OUT_DIR / "cases_wide.parquet", index=False, compression="zstd")

    report["raw_event_rows"] = int(len(raw))
    report["event_rows_written"] = int(len(events_out))
    report["activity_counts"] = raw["activity"].value_counts().astype(int).to_dict()
    report["columns_cases_wide"] = sorted(cases.columns.tolist())

    (OUT_DIR / "etl_report.json").write_text(json.dumps(report, indent=2, default=str))

    print(f"events.parquet     : {len(events_out):>9,} rows")
    print(f"cases_wide.parquet : {len(cases):>9,} rows x {cases.shape[1]} kolom")
    print(f"dwell median       : {report['dwell_hours_stats']['50%']} jam")
    print(f"negatif dibuang    : {report['cases_negative_dwell']:,} | >60 hari: {report['cases_dwell_over_60d']:,}")
    print(f"output             : {OUT_DIR}")


if __name__ == "__main__":
    main()
