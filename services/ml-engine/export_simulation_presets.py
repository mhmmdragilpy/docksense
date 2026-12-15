"""
Export 5 real multi-scale simulation presets from Mendeley cases_wide.parquet.
Strictly separates safe pre-arrival / physical arrival timestamps from post-hoc ground truth.
"""
from __future__ import annotations

import json
from pathlib import Path
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
PARQUET_PATH = ROOT / "services" / "ml-engine" / "data" / "processed" / "cases_wide.parquet"
SAMPLE_50_PATH = ROOT / "apps" / "server" / "data" / "sample_manifest_50.json"
ROOT_SAMPLE_50_PATH = ROOT / "manifest_baplie_50_kontainer.json"
OUT_DIR = ROOT / "apps" / "server" / "data" / "presets"


def iso_or_none(val) -> str | None:
    if val is None or pd.isna(val):
        return None
    ts = pd.Timestamp(val)
    return ts.strftime("%Y-%m-%dT%H:%M:%S")


def row_to_manifest_item(row: pd.Series, initial_state: str = "ARRIVING") -> dict:
    size = 40 if int(row["ctr_size"]) >= 40 else 20
    iso_code = "40GP" if size == 40 else "20GP"
    case_id = str(row["case_id"])
    container_number = case_id.split("-")[0] if "-" in case_id else case_id[:11]
    line = str(row["shipping_line"]) if pd.notna(row["shipping_line"]) else container_number[:4]
    atb_ts = pd.Timestamp(row["ts_vessel_atb"]) if pd.notna(row["ts_vessel_atb"]) else pd.Timestamp("2021-09-09T12:00:00")
    date_tag = atb_ts.strftime("%Y%m%d")

    lead_h = float(row["lead_baplie_atb_h"]) if pd.notna(row["lead_baplie_atb_h"]) else 18.0
    baplie_h = int(row["baplie_hour"]) if pd.notna(row["baplie_hour"]) else int(atb_ts.hour)
    arr_month = int(row["arrival_month"]) if pd.notna(row["arrival_month"]) else int(atb_ts.month)
    arr_dow = int(row["arrival_dow"]) if pd.notna(row["arrival_dow"]) else int(atb_ts.dayofweek)
    weight = round(float(row["gross_ton"]) if pd.notna(row["gross_ton"]) else (26.0 if size == 40 else 16.0), 2)
    ctr_type = str(row["ctr_type"]) if pd.notna(row["ctr_type"]) else "DRY"
    doc_type = str(row["job_del_doctype"]) if pd.notna(row["job_del_doctype"]) else "SPPB"

    # Physical exit clock: ts_unstack_to_truck (fallback ts_truck_out only if NaT)
    exit_ts = row["ts_unstack_to_truck"] if pd.notna(row["ts_unstack_to_truck"]) else row["ts_truck_out"]
    actual_dwell = round(float(row["dwell_hours"]), 2) if pd.notna(row["dwell_hours"]) else None
    actual_stack_dwell = round(float(row["dwell_stack_hours"]), 2) if pd.notna(row["dwell_stack_hours"]) else actual_dwell
    actual_block = str(row["yard_block"]) if pd.notna(row["yard_block"]) else None

    status_map = {
        "IN_YARD": "STACKED",
        "WAITING_DISCHARGE": "PRE_ARRIVAL",
        "ARRIVING": "PRE_ARRIVAL",
    }

    return {
        "id": case_id,
        "containerNumber": container_number,
        "isoCode": iso_code,
        "size": size,
        "weightTon": weight,
        "shippingLine": line,
        "destinationPort": "IDJKT",
        "status": status_map.get(initial_state, "PRE_ARRIVAL"),
        "ctrType": ctr_type,
        "jobDelDoctype": doc_type,
        "leadBaplieAtbHours": round(lead_h, 2),
        "orderRef": f"ORD-{line}-{date_tag}",
        "baplieHour": baplie_h,
        "arrivalMonth": arr_month,
        "arrivalDow": arr_dow,
        # Safe chronological arrival metadata (used for Manual FIFO ordering & EWS wave timing; ZERO leakage)
        "baplieAt": iso_or_none(row["ts_baplie"]),
        "vesselAtbAt": iso_or_none(row["ts_vessel_atb"]),
        "dischargedAt": iso_or_none(row["ts_discharge"]),
        "stackedAt": iso_or_none(row["ts_stack"]),
        "initialState": initial_state,
        "sourceYardBlock": actual_block,
        # Quarantined post-hoc validation only — stripped strictly before ML inference!
        "actualDwellHours": actual_dwell,
        "actualStackDwellHours": actual_stack_dwell,
        "actualExitAt": iso_or_none(exit_ts),
    }


def teu_of(items: list[dict]) -> int:
    return sum(2 if it["size"] >= 40 else 1 for it in items)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    df = pd.read_parquet(PARQUET_PATH)
    df_by_id = df.set_index("case_id", drop=False)
    exit_col = df["ts_unstack_to_truck"].fillna(df["ts_truck_out"])

    # 1. quick_50: preserve exact 50 real containers from sample_manifest_50.json, enriched with real timestamps
    old_50 = json.loads(SAMPLE_50_PATH.read_text(encoding="utf-8"))
    quick_50: list[dict] = []
    for entry in old_50:
        cid = entry["id"]
        if cid in df_by_id.index:
            row = df_by_id.loc[cid]
            if isinstance(row, pd.DataFrame):
                row = row.iloc[0]
            quick_50.append(row_to_manifest_item(row, "ARRIVING"))
        else:
            quick_50.append(entry)
    # Sort chronologically by ts_stack (with ATB fallback) so raw table matches real physical RTG sequence
    quick_50.sort(key=lambda x: (x.get("stackedAt") or x.get("vesselAtbAt") or "", x["id"]))

    # Sync enriched 50-container sample back to existing sample paths for full backward compatibility
    SAMPLE_50_PATH.write_text(json.dumps(quick_50, indent=2), encoding="utf-8")
    ROOT_SAMPLE_50_PATH.write_text(json.dumps(quick_50, indent=2), encoding="utf-8")

    # 2. shift_250: 250 real containers arriving on 2021-09-09 (1 operational shift)
    t0 = pd.Timestamp("2021-09-09 00:00:00")
    t1 = pd.Timestamp("2021-09-09 23:59:59")
    sep09_arr = df[(df["ts_vessel_atb"] >= t0) & (df["ts_vessel_atb"] <= t1)].sort_values(
        ["ts_stack", "ts_vessel_atb", "case_id"]
    )
    shift_250_df = sep09_arr.head(250)
    shift_250 = [row_to_manifest_item(r, "ARRIVING") for _, r in shift_250_df.iterrows()]

    # 3. block_l_day1: Real 1-day operational snapshot of Block L on 2021-09-09 (IN_YARD + ARRIVING + WAITING_DISCHARGE)
    in_yard_start_mask = (df["ts_stack"] < t0) & (exit_col > t0)
    arr_sep09_mask = (df["ts_vessel_atb"] >= t0) & (df["ts_vessel_atb"] <= t1)
    wait_sep09_mask = arr_sep09_mask & (df["ts_stack"].isna() | (df["ts_stack"] > t1))

    blk_l_mask = df["yard_block"] == "L"
    blk_l_in_yard = df[blk_l_mask & in_yard_start_mask].sort_values(["ts_stack", "case_id"])
    blk_l_arr = df[blk_l_mask & arr_sep09_mask & (~wait_sep09_mask)].sort_values(["ts_stack", "ts_vessel_atb", "case_id"])
    blk_l_wait = df[blk_l_mask & wait_sep09_mask].sort_values(["ts_vessel_atb", "ts_stack", "case_id"])

    block_l_day1 = (
        [row_to_manifest_item(r, "IN_YARD") for _, r in blk_l_in_yard.iterrows()]
        + [row_to_manifest_item(r, "ARRIVING") for _, r in blk_l_arr.iterrows()]
        + [row_to_manifest_item(r, "WAITING_DISCHARGE") for _, r in blk_l_wait.iterrows()]
    )

    # 4. terminal_day1_sep09: Full 10-block real snapshot on 2021-09-09
    all_in_yard = df[in_yard_start_mask].sort_values(["ts_stack", "case_id"])
    all_arr = df[arr_sep09_mask & (~wait_sep09_mask)].sort_values(["ts_stack", "ts_vessel_atb", "case_id"])
    all_wait = df[wait_sep09_mask].sort_values(["ts_vessel_atb", "ts_stack", "case_id"])

    terminal_day1_sep09 = (
        [row_to_manifest_item(r, "IN_YARD") for _, r in all_in_yard.iterrows()]
        + [row_to_manifest_item(r, "ARRIVING") for _, r in all_arr.iterrows()]
        + [row_to_manifest_item(r, "WAITING_DISCHARGE") for _, r in all_wait.iterrows()]
    )

    # 5. peak_2day_sep03_04: Peak 48h real arrivals (2021-09-03..04 = 3,431 containers / 5,535 TEU)
    p2_t0 = pd.Timestamp("2021-09-03 00:00:00")
    p2_t1 = pd.Timestamp("2021-09-04 23:59:59")
    peak_2day_df = df[(df["ts_vessel_atb"] >= p2_t0) & (df["ts_vessel_atb"] <= p2_t1)].sort_values(
        ["ts_stack", "ts_vessel_atb", "case_id"]
    )
    peak_2day_sep03_04 = [
        row_to_manifest_item(
            r,
            "WAITING_DISCHARGE" if (pd.isna(r["ts_stack"]) or pd.Timestamp(r["ts_stack"]) > p2_t1) else "ARRIVING",
        )
        for _, r in peak_2day_df.iterrows()
    ]

    presets_data = [
        {
            "id": "quick_50",
            "label": "Demo 50 (1 Gelombang)",
            "shortLabel": "50 Unit",
            "dateWindow": "2021-09-09",
            "scope": "SINGLE_ZONE",
            "description": "50 peti kemas impor riil 2021-09-09 lintas 8 pelayaran — detail 3D penuh & ideal uji bawah kapasitas.",
            "defaultCapacity": {"bays": 6, "rows": 3, "tiers": 4, "capacityTeu": 114},
            "tightCapacity": {"bays": 3, "rows": 3, "tiers": 4, "capacityTeu": 54},
            "items": quick_50,
        },
        {
            "id": "shift_250",
            "label": "1 Shift 250 (Sep 9)",
            "shortLabel": "250 Unit",
            "dateWindow": "2021-09-09 (1 Shift)",
            "scope": "SINGLE_BLOCK",
            "description": "250 peti kemas riil satu shift kedatangan 2021-09-09 (498 TEU) — menguji zona WASPADA (~80% YOR) & Instanced 3D.",
            "defaultCapacity": {"bays": 16, "rows": 6, "tiers": 4, "capacityTeu": 620},
            "tightCapacity": {"bays": 10, "rows": 6, "tiers": 4, "capacityTeu": 360},
            "items": shift_250,
        },
        {
            "id": "block_l_day1",
            "label": "1 Hari Blok L (510 Unit · Sep 9)",
            "shortLabel": "Blok L (510)",
            "dateWindow": "2021-09-09 00:00–23:59",
            "scope": "SINGLE_BLOCK",
            "targetBlockId": "L",
            "description": "Snapshot nyata Blok L (kapasitas 32×6×4 = 768 TEU): 335 IN_YARD + 100 tiba + 75 menunggu bongkar — bukti nyata kontainer di lokasi & antrean.",
            "defaultCapacity": {"bays": 32, "rows": 6, "tiers": 4, "capacityTeu": 768},
            "tightCapacity": {"bays": 24, "rows": 6, "tiers": 4, "capacityTeu": 600},
            "items": block_l_day1,
        },
        {
            "id": "terminal_day1_sep09",
            "label": "1 Hari Terminal Penuh (3.477 Unit · Sep 9)",
            "shortLabel": "1 Hari (3.477)",
            "dateWindow": "2021-09-09 (10 Blok)",
            "scope": "TERMINAL_10_BLOCKS",
            "description": "Snapshot penuh 10 blok (5.592 TEU): 2.426 IN_YARD + 361 bongkar hari itu + 690 terdaftar menunggu bongkar.",
            "defaultCapacity": {"bays": 160, "rows": 6, "tiers": 4, "capacityTeu": 5592},
            "tightCapacity": {"bays": 120, "rows": 6, "tiers": 4, "capacityTeu": 4200},
            "items": terminal_day1_sep09,
        },
        {
            "id": "peak_2day_sep03_04",
            "label": "Puncak 2 Hari (3.431 Unit · Sep 3–4)",
            "shortLabel": "2 Hari (3.431)",
            "dateWindow": "2021-09-03 s.d. 2021-09-04",
            "scope": "TERMINAL_10_BLOCKS",
            "description": "Jendela 48 jam tersibuk di dataset Mendeley (3.431 kontainer / 5.535 TEU) — uji transisi NORMAL → WASPADA → KRITIS → Antrean Overflow.",
            "defaultCapacity": {"bays": 150, "rows": 6, "tiers": 4, "capacityTeu": 5200},
            "tightCapacity": {"bays": 115, "rows": 6, "tiers": 4, "capacityTeu": 4000},
            "items": peak_2day_sep03_04,
        },
    ]

    catalog = []
    for p in presets_data:
        items = p["items"]
        in_yard_n = sum(1 for x in items if x.get("initialState") == "IN_YARD")
        waiting_n = sum(1 for x in items if x.get("initialState") == "WAITING_DISCHARGE")
        arriving_n = sum(1 for x in items if x.get("initialState") == "ARRIVING")
        total_teu = teu_of(items)
        companies = len({x["shippingLine"] for x in items})

        out_path = OUT_DIR / f"{p['id']}.json"
        out_path.write_text(json.dumps(items, separators=(",", ":")), encoding="utf-8")

        catalog.append(
            {
                "id": p["id"],
                "label": p["label"],
                "shortLabel": p["shortLabel"],
                "dateWindow": p["dateWindow"],
                "scope": p["scope"],
                "targetBlockId": p.get("targetBlockId"),
                "description": p["description"],
                "containerCount": len(items),
                "totalTeu": total_teu,
                "inYardCount": in_yard_n,
                "arrivingCount": arriving_n,
                "waitingCount": waiting_n,
                "companyCount": companies,
                "defaultCapacity": p["defaultCapacity"],
                "tightCapacity": p["tightCapacity"],
            }
        )
        print(
            f"[OK] {p['id']:22s} | n={len(items):4d} ({total_teu:4d} TEU) | "
            f"IN_YARD={in_yard_n:4d} ARR={arriving_n:4d} WAIT={waiting_n:4d} | lines={companies:3d} -> {out_path.name}"
        )

    (OUT_DIR / "index.json").write_text(json.dumps(catalog, indent=2), encoding="utf-8")
    print(f"[DONE] Wrote catalog + 5 real presets to {OUT_DIR}")


if __name__ == "__main__":
    main()
