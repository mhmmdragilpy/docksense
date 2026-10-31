"""ETL dataset sintetis berskema lengkap -> validasi arsitektur Dock-Sense.

Sumber : https://databasesample.com/datasets/port-container-dwell-time-log (V1, CC0 1.0)
         4 CSV: containers.csv, vessel_calls.csv, yard_blocks.csv, hauliers.csv (527 baris)
Output : services/ml-engine/data/synthetic/
           containers.csv  vessel_calls.csv  yard_blocks.csv  hauliers.csv  (cache unduhan)
           synthetic_join.parquet   - containers <-> vessel_calls <-> yard_blocks <-> hauliers
           etl_synthetic_report.json - bukti join, censoring, dan cek kualitas waktu

ATURAN (docs/DATASET-RESEARCH.md §3 & §6.3):
  Dataset ini SINTETIS dan hanya 527 baris -> hanya untuk menguji bahwa skema,
  query, dan modul analisis Dock-Sense menerima skema lengkap. TIDAK PERNAH
  digabung ke data training dan TIDAK BOLEH menghasilkan angka MAE/rho.

Jalankan: python data/etl_synthetic.py [--refresh]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import urllib.request
from pathlib import Path

import pandas as pd

ML_ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ML_ROOT / "data" / "synthetic"

BASE_URL = (
    "https://database-sample-website.s3.eu-north-1.amazonaws.com/"
    "datasets/port-container-dwell-time-log/v1/csv"
)
FILES = {
    "containers": "containers.csv",
    "vessel_calls": "vessel_calls.csv",
    "yard_blocks": "yard_blocks.csv",
    "hauliers": "hauliers.csv",
}
JOIN_KEYS = {
    "vessel_call_id": ("vessel_calls", "id"),
    "yard_block_id": ("yard_blocks", "id"),
    "haulier_id": ("hauliers", "id"),
}


def fetch(name: str, filename: str, refresh: bool) -> Path:
    path = OUT_DIR / filename
    if path.exists() and not refresh:
        return path
    url = f"{BASE_URL}/{filename}"
    print(f"  unduh {filename} ...", end=" ", flush=True)
    with urllib.request.urlopen(url, timeout=60) as resp:  # nosec - URL konstanta, HTTPS
        payload = resp.read()
    path.write_bytes(payload)
    print(f"{len(payload) / 1024:.1f} kB")
    return path


def load_tables(refresh: bool) -> dict[str, pd.DataFrame]:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    tables = {}
    for key, filename in FILES.items():
        path = fetch(key, filename, refresh)
        df = pd.read_csv(path)
        df.columns = [c.strip() for c in df.columns]
        tables[key] = df
    return tables


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def parse_times(df: pd.DataFrame, cols: list[str]) -> pd.DataFrame:
    for c in cols:
        df[c] = pd.to_datetime(df[c], errors="coerce")
    return df


def build_joined(tables: dict[str, pd.DataFrame], report: dict) -> pd.DataFrame:
    ctr = tables["containers"].copy()
    report["containers_rows"] = int(len(ctr))

    # 1. Kontrak & integritas kunci
    report["required_columns"] = [
        c for c in [
            "id", "vessel_call_id", "container_no", "size_class", "cargo_class", "gross_weight_t",
            "yard_block_id", "discharged_at", "customs_status", "customs_cleared_at", "status",
            "gate_out_at", "haulier_id",
        ] if c in ctr.columns
    ]
    report["missing_columns"] = [
        c for c in [
            "id", "vessel_call_id", "container_no", "size_class", "cargo_class", "gross_weight_t",
            "yard_block_id", "discharged_at", "customs_status", "customs_cleared_at", "status",
            "gate_out_at", "haulier_id",
        ] if c not in ctr.columns
    ]
    report["duplicate_container_no"] = int(ctr["container_no"].duplicated().sum())

    # 2. Join 4 tabel (left join: kontainer tetap utuh walau dimensi hilang)
    joined = ctr
    join_report = {}
    for fk, (table, pk) in JOIN_KEYS.items():
        right = tables[table].rename(columns={pk: fk})
        n_null_fk = int(joined[fk].isna().sum())
        matched = joined[fk].isin(right[fk])
        # haulier_id kosong pada kontainer "in yard" -> bukan kegagalan join referensial
        n_unmatched = int((~matched & joined[fk].notna()).sum())
        before = joined.shape[1]
        joined = joined.merge(right, on=fk, how="left", validate="many_to_one")
        join_report[fk] = {
            "table": table,
            "rows_right": int(len(right)),
            "null_fk": n_null_fk,
            "unmatched_fk": n_unmatched,
            "columns_added": int(joined.shape[1] - before),
        }
    report["joins"] = join_report
    report["all_fk_match"] = all(v["unmatched_fk"] == 0 for v in join_report.values())

    # 3. Waktu & censoring
    joined = parse_times(joined, ["discharged_at", "customs_cleared_at", "gate_out_at", "berthed_at"])
    joined["dwell_hours"] = (joined["gate_out_at"] - joined["discharged_at"]).dt.total_seconds() / 3600
    joined["customs_clearance_hours"] = (
        joined["customs_cleared_at"] - joined["discharged_at"]
    ).dt.total_seconds() / 3600
    joined["event_censored"] = joined["gate_out_at"].isna()

    status_counts = joined["status"].astype(str).str.strip().value_counts()
    report["status_distribution"] = {str(k): int(v) for k, v in status_counts.items()}
    report["censored_rows"] = int(joined["event_censored"].sum())
    report["censored_pct"] = round(float(joined["event_censored"].mean() * 100), 2)
    report["censoring_consistent"] = bool(
        (joined.loc[joined["event_censored"], "status"].astype(str).str.strip() == "in yard").all()
        and joined.loc[~joined["event_censored"], "status"].astype(str).str.strip().eq("gated out").all()
    )
    # Data terkumpul = waktu observasi terakhir; dipakai survival.py untuk censoring.
    joined["snapshot_at"] = joined[["discharged_at", "gate_out_at"]].max(axis=1).max()
    joined["censored_elapsed_hours"] = (
        joined["snapshot_at"] - joined["discharged_at"]
    ).dt.total_seconds() / 3600

    # 4. Cek kualitas event (bandingkan dengan temuan dataset inti, dok. §0.6)
    dwell = joined.loc[~joined["event_censored"], "dwell_hours"].dropna()
    report["observed_dwell_stats_h"] = {
        k: round(float(v), 2) for k, v in
        dwell.describe(percentiles=[0.5, 0.9]).to_dict().items()
    }
    report["negative_observed_dwell"] = int((dwell < 0).sum())
    cust = joined["customs_clearance_hours"]
    report["customs_cleared_before_discharged"] = int((cust < 0).sum())
    report["customs_missing"] = int(joined["customs_cleared_at"].isna().sum())

    # 5. Distribusi untuk desain survival / EWS
    report["customs_status_distribution"] = {
        str(k): int(v) for k, v in joined["customs_status"].astype(str).str.strip().value_counts().items()
    }
    report["haulier_missing"] = int(joined["haulier_id"].isna().sum())
    report["blocks_used"] = int(joined["yard_block_id"].nunique())
    report["vessel_calls_used"] = int(joined["vessel_call_id"].nunique())
    report["cargo_class_distribution"] = {
        str(k): int(v) for k, v in joined["cargo_class"].astype(str).value_counts().items()
    }
    report["size_class_distribution"] = {
        str(k): int(v) for k, v in joined["size_class"].astype(str).value_counts().items()
    }
    return joined


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true", help="unduh ulang CSV walau sudah ada")
    args = ap.parse_args()

    tables = load_tables(args.refresh)
    report: dict = {
        "source": "database-sample.com / port-container-dwell-time-log (V1, CC0 1.0, 2026)",
        "usage": "ARSITEKTUR SAJA — sintetis, 527 baris, bukan benchmark akurasi model",
        "files": {
            f"{key}.csv": {"rows": int(len(df)), "sha256": sha256(OUT_DIR / FILES[key])}
            for key, df in tables.items()
        },
    }

    joined = build_joined(tables, report)
    joined.to_parquet(OUT_DIR / "synthetic_join.parquet", index=False, compression="zstd")
    report["joined_rows"] = int(len(joined))
    report["joined_columns"] = int(joined.shape[1])
    (OUT_DIR / "etl_synthetic_report.json").write_text(json.dumps(report, indent=2, default=str))

    print(f"\njoin 4 tabel      : {len(joined)} baris x {joined.shape[1]} kolom "
          f"| semua FK cocok: {report['all_fk_match']}")
    print(f"status            : {report['status_distribution']}")
    print(f"tersensor         : {report['censored_rows']} ({report['censored_pct']}%) "
          f"| konsisten dengan gate_out_at null: {report['censoring_consistent']}")
    if report["observed_dwell_stats_h"]:
        print(f"dwell aktual med  : {report['observed_dwell_stats_h'].get('50%')} jam "
              f"(n={int(report['observed_dwell_stats_h']['count'])})")
    print(f"output            : {OUT_DIR}")


if __name__ == "__main__":
    main()
