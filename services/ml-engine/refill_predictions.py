"""Isi kolom prediksi & K-Prototypes kontainer warisan langsung dari ML engine."""

import json
import sqlite3
import sys
import urllib.request

ML = "http://127.0.0.1:8000"
db = sqlite3.connect(sys.argv[1])
db.row_factory = sqlite3.Row

# Pastikan kolom baru ada pada DB lama
cols = {r["name"] for r in db.execute("PRAGMA table_info(containers)").fetchall()}
for col, col_type in (
    ("xgb_predicted_dwell_hours", "real"),
    ("kproto_cluster", "integer"),
    ("kproto_zone", "text"),
):
    if col not in cols:
        db.execute(f"ALTER TABLE containers ADD COLUMN {col} {col_type}")
db.commit()

rows = db.execute(
    """SELECT * FROM containers
       WHERE (predicted_p90_hours IS NULL OR kproto_cluster IS NULL OR xgb_predicted_dwell_hours IS NULL)
         AND assigned_block_id IN (SELECT id FROM yard_blocks)"""
).fetchall()
print("baris perlu diisi:", len(rows))
if not rows:
    sys.exit(0)


def infer_batch(chunk: list[sqlite3.Row]) -> list[dict]:
    items = []
    for r in chunk:
        items.append({
            "container_id": r["id"],
            "ctr_size": int(r["size"]),
            "gross_ton": min(max(r["weight_ton"] or 1.0, 0.1), 60.0),
            "ctr_type": r["ctr_type"] or "DRY",
            "job_del_doctype": r["job_del_doctype"] or "SPPB",
            "lead_baplie_atb_h": float(r["lead_baplie_atb_hours"]) if r["lead_baplie_atb_hours"] is not None else 22.0,
            "baplie_hour": 8,
            "arrival_month": 8,
            "arrival_dow": 2,
            "yard_block": r["assigned_block_id"] or "UNKNOWN",
            "shipping_line": r["shipping_line"] or (r["container_number"] or "UNKNOWN")[:4],
        })
    req = urllib.request.Request(
        f"{ML}/predict/batch",
        data=json.dumps({"containers": items}).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp)["data"]


CHUNK = 500
for i in range(0, len(rows), CHUNK):
    preds = infer_batch(rows[i : i + CHUNK])
    for p in preds:
        db.execute(
            """UPDATE containers SET predicted_dwell_hours=?, predicted_p25_hours=?, predicted_p75_hours=?,
                   predicted_p90_hours=?, ci_low_hours=?, ci_high_hours=?, predicted_cluster=?, risk_level=?,
                   model_variant=?, xgb_predicted_dwell_hours=?, kproto_cluster=?, kproto_zone=?
               WHERE id=?""",
            (
                p.get("predicted_dwell_hours"),
                p["quantiles"]["q25"],
                p["quantiles"]["q75"],
                p["quantiles"]["q90"],
                p["interval"]["low_hours"],
                p["interval"]["high_hours"],
                p["cluster_label"],
                p["risk"],
                p["variant"],
                p.get("xgb_predicted_dwell_hours"),
                p.get("kproto_cluster_id"),
                p.get("kproto_zone"),
                p["container_id"],
            ),
        )
db.commit()
print(
    "diisi:",
    len(rows),
    "| kproto NULL:",
    db.execute("SELECT COUNT(*) FROM containers WHERE kproto_cluster IS NULL").fetchone()[0],
)
