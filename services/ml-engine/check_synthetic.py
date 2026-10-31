"""Uji integrasi sintetis (527 baris, CC0) -> arsitektur Dock-Sense.

BUKAN evaluasi akurasi. Tujuan:
  1. Menegaskan dataset sintetis TIDAK ikut training (pemeriksaan parquet processed).
  2. Mencocokkan kolom skema sintetis -> kontrak server `containerInput`
     (apps/server/src/modules/ml/routes.ts) dan payload API ML engine.
  3. Menguji alokator yard pada kontainer ber-skema lengkap (haulier/customs) tanpa
     perubahan kode produksi: konversi ke format `place()` dan cek 0 crash.
  4. Mencatat field yang TIDAK bisa dialirkan ke skema SQLite (gap), untuk ditindaklanjuti
     bila data Pelindo (skema lengkap) benar-benar diperoleh.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

from allocation import DEFAULT_BLOCKS, YardAllocator
from features import PRE_STRICT_SPEC, PROCESSED, build_matrix, load_cases
from train import prepare
from triage import TriageResult

ML_ROOT = Path(__file__).resolve().parent
SYNTH = ML_ROOT / "data" / "synthetic" / "synthetic_join.parquet"
OUT = ML_ROOT / "artifacts" / "synthetic_schema_check.json"

# Kontrak server (routes.ts) -> padanan kolom sintetis. None = tidak tersedia (gap).
SERVER_CONTRACT = {
    "id": None,                       # butuh container_no + tanggal; sintetis tidak punya tanggal masuknya
    "containerNumber": "container_no",
    "isoCode": "size_class",          # format "40 ft"/"40 ft high cube"; server pakai '20GP'/'40HC'
    "size": "size_class",             # perlu ekstraksi angka -> 20/40
    "weightTon": "gross_weight_t",
    "shippingLine": None,             # sintetis hanya punya vessel/service, bukan carrier
    "destinationPort": None,
    "status": "status",               # 'gated out'/'in yard' -> PRE_ARRIVAL/DISCHARGED/STACKED/TRUCK_OUT
    "ctrType": "cargo_class",         # sintetis pakai kelas kargo, bukan DRY/RFR/TNK
    "jobDelDoctype": None,            # customs_status sebagian padanan, nilai tidak sama
    "leadBaplieAtbHours": None,       # tidak ada timestamp BAPLIE
    "assignedBlockId": "yard_block_id",
}

# Kolom API ML (DwellPredictRequest) -> sumber
API_CONTRACT = {
    "container_id": "container_no",
    "ctr_size": "size_class",
    "gross_ton": "gross_weight_t",
    "ctr_type": "DRY (asumsi impor dry)",
    "job_del_doctype": "UNKNOWN",
    "lead_baplie_atb_h": "median dataset inti",
    "baplie_hour": "median dataset inti",
    "arrival_month": "discharged_at.month (data sintetis Februari, di luar periode latih)",
    "arrival_dow": "median dataset inti",
    "yard_block": "yard_block_id",
}

# Skema sintetis dengan nilai analitis tetapi TIDAK ada di tabel SQLite saat ini.
SCHEMA_GAP = {
    "customs_status": "tidak ada kolom; server hanya bisa menyimpan flag karantina",
    "customs_cleared_at": "tidak ada; ini fitur paling bernilai (40-60 % dwell menurut literatur)",
    "customs_clearance_hours": "kolom turunan; tidak bisa disimpan",
    "haulier_id / fleet_type": "tidak ada entitas haulier di SQLite",
    "vessel_call_id / vessel_name / service": "kontainer hanya menyimpan shippingLine (carrier)",
    "yard_block_id.zone / tiers_high": "yard_blocks tidak punya zona & tinggi maksimum riil",
    "gate_out_at nullable (censoring)": "schema containers punya gateOutAt, tapi status "
                                        "belum punya label censored untuk survival",
}


def size_from_class(s: str) -> int:
    return 40 if str(s).startswith("40") else 20


def check_training_isolation() -> dict:
    """Pastikan baris sintetis tidak masuk parquet training."""
    cases = pd.read_parquet(PROCESSED / "cases_wide.parquet", columns=["case_id", "ctr_type", "yard_slot"])
    synth = pd.read_parquet(SYNTH, columns=["container_no", "yard_block_id"])
    overlap = int(cases["case_id"].str[:11].isin(synth["container_no"]).sum())
    return {
        "processed_rows": int(len(cases)),
        "synthetic_rows": int(len(synth)),
        "container_no_overlap": overlap,
        "isolated": overlap == 0 and not (cases["ctr_type"] != "DRY").any(),
        "note": "training hanya DRY dari dataset inti; sintetis cargo_class (bukan DRY/RFR) "
                "dan nomor kontainer tidak ada di processed parquet",
    }


def check_allocator(joined: pd.DataFrame) -> dict:
    """Alirkan kontainer sintetis ke YardAllocator memakai triage dari prediksi model inti."""
    import joblib

    from features import load_cases

    art = joblib.load(ML_ROOT / "artifacts" / "quantile_pre_arrival_strict.joblib")
    spec = art["spec"]
    # Statistik median fitur dari dataset inti (untuk field yang tidak ada di sintetis)
    core = load_cases(start=None)
    X_core = build_matrix(core, spec)[0]
    med = {c: float(pd.to_numeric(X_core[c], errors="coerce").median()) for c in spec.numeric if c in X_core}
    mode = {c: str(X_core[c].mode().iloc[0]) for c in spec.categorical}

    rows = []
    for _, r in joined.iterrows():
        ym = pd.Timestamp(r["discharged_at"]).month
        rows.append({
            "ctr_size": size_from_class(r["size_class"]),
            "gross_ton": float(r["gross_weight_t"]),
            "lead_baplie_atb_h": med.get("lead_baplie_atb_h", 22.0),
            "baplie_hour": med.get("baplie_hour", 9.0),
            "arrival_month": float(ym),
            "arrival_dow": float(med.get("arrival_dow", 2.0)),
            "ctr_type": mode.get("ctr_type", "DRY"),
            "job_del_doctype": "UNKNOWN",
            "yard_block": str(r["yard_block_id"]),
        })
    frame = pd.DataFrame(rows)
    # Kolom kategori model dilatih dengan kategori inti (bukan "UNKNOWN"); penambahan kategori
    # baru memunculkan warning "train and valid dataset categorical_feature do not match",
    # jadi dipaksa memakai kategori model agar senyap seperti jalur produksi main.py.
    booster = art["models"][0.50].booster_
    cat_cache = (booster.pandas_categorical or []) + [None] * 0
    # Booster menyimpan kategori dalam urutan kolom kategorikal saat fit; LightGBM mengurutkan
    # nama kolom kategorikal secara alfabetis saat menyimpannya.
    cat_names = sorted(spec.categorical)
    cat_lookup = {name: pd.Categorical([], categories=cats).categories
                  for name, cats in zip(cat_names, cat_cache)}
    for c in spec.categorical:
        cats = cat_lookup.get(c)
        vals = frame[c].astype(str)
        if cats is not None:
            vals = vals.where(vals.isin(cats), cats[0])
            frame[c] = pd.Categorical(vals, categories=cats)
        else:
            frame[c] = vals.astype("category")
    frame = frame[spec.columns]
    frame = prepare(frame, spec)
    preds = np.vstack([art["models"][q].predict(frame) for q in sorted(art["models"])])
    preds = np.maximum.accumulate(preds, axis=0)

    th = joblib.load(ML_ROOT / "artifacts" / "triage_config.joblib")["thresholds"]
    alloc = YardAllocator(DEFAULT_BLOCKS)
    labels, unassigned = [], 0
    for i, r in joined.reset_index(drop=True).iterrows():
        p25, p50, p75, p90 = (float(preds[j, i]) for j in range(4))
        slow_floor = th.get("slow_median_min_h") or th["slow_q50_h"]
        if p50 > slow_floor:
            label, risk = "SLOW", "HIGH" if p90 > th["slow_q90_h"] * 1.5 else "MEDIUM"
        elif p50 > th["fast_q50_h"]:
            label, risk = "MEDIUM", "HIGH" if p90 > th["slow_q90_h"] else "MEDIUM"
        else:
            label, risk = "FAST", "LOW" if p90 <= th["slow_q50_h"] else "MEDIUM"
        tri = TriageResult(label=label, cluster_id={"FAST": 0, "MEDIUM": 1, "SLOW": 2}[label],
                           p25_h=p25, median_h=p50, p75_h=p75, p90_h=p90, risk=risk, rationale="")
        pl = alloc.place({
            "container_id": r["container_no"],
            "ctr_size": size_from_class(r["size_class"]),
            "ctr_type": "DRY",
            "gross_ton": float(r["gross_weight_t"]),
        }, tri)
        unassigned += pl.block_id == "UNASSIGNED"
        labels.append(label)
    snap = alloc.snapshot()
    return {
        "n": int(len(joined)),
        "unassigned": int(unassigned),
        "label_distribution": pd.Series(labels).value_counts().to_dict(),
        "slots_filled": int(sum(1 for s in snap if s["used_teu"] > 0)),
        "capacity_teu_total": int(sum(s["capacity_teu"] for s in snap)),
        "crash_free": unassigned == 0,
    }


def check_survival_input(joined: pd.DataFrame) -> dict:
    """Bukti bahwa kasus 'in yard' bisa dipakai sebagai data tersensor."""
    cens = joined["gate_out_at"].isna()
    return {
        "censored": int(cens.sum()),
        "censored_pct": round(float(cens.mean() * 100), 2),
        "censored_has_elapsed": bool(joined.loc[cens, "censored_elapsed_hours"].notna().all()),
        "min_censored_elapsed_h": round(float(joined.loc[cens, "censored_elapsed_hours"].min()), 2),
        "observed_median_h": round(float(joined.loc[~cens, "dwell_hours"].median()), 2),
        "sanity": bool(joined.loc[cens, "censored_elapsed_hours"].min() > 0),
    }


def main() -> None:
    joined = pd.read_parquet(SYNTH)
    report = {
        "source": "database-sample port-container-dwell-time-log (CC0), sintetis",
        "usage": "ARSITEKTUR ONLY - tidak dipakai training, tidak ada klaim MAE/rho",
        "training_isolation": check_training_isolation(),
        "server_contract_mapping": SERVER_CONTRACT,
        "server_contract_gaps": [k for k, v in SERVER_CONTRACT.items() if v is None],
        "ml_api_mapping": API_CONTRACT,
        "schema_gap": SCHEMA_GAP,
        "survival_input": check_survival_input(joined),
        "allocator": check_allocator(joined),
    }
    OUT.write_text(json.dumps(report, indent=2, default=str))
    q = lambda x: {"ya": "OK", "tidak": "GAP"}[  # noqa: E731
        "ya" if x else "tidak"]
    print(f"isolasi training     : {q(report['training_isolation']['isolated'])} "
          f"(overlap kontainer {report['training_isolation']['container_no_overlap']})")
    print(f"kontrak server       : {len(SERVER_CONTRACT) - len(report['server_contract_gaps'])}/"
          f"{len(SERVER_CONTRACT)} kolom terpetakan; gap: {report['server_contract_gaps']}")
    print(f"input survival       : {report['survival_input']}")
    print(f"alokator             : {report['allocator']}")
    print(f"\nSaved -> {OUT.relative_to(ML_ROOT)}")


if __name__ == "__main__":
    main()
