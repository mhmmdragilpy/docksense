"""Isi kolom prediksi kontainer warisan langsung dari ML engine (tanpa lewat API/DB tulis)."""

import json
import sqlite3
import sys
import urllib.request

ML = "http://127.0.0.1:8000"
db = sqlite3.connect(sys.argv[1])
db.row_factory = sqlite3.Row

rows = db.execute(
    """SELECT * FROM containers
       WHERE predicted_p90_hours IS NULL
         AND assigned_block_id IN (SELECT id FROM yard_blocks)"""
).fetchall()
print("baris perlu diisi:", len(rows))
if not rows:
    sys.exit(0)


def infer(r: sqlite3.Row) -> dict:
    payload = {
        "container_id": r["id"],
        "ctr_size": int(r["size"]),
        "gross_ton": min(max(r["weight_ton"] or 1.0, 0.1), 60.0),
        "ctr_type": "DRY",
        "job_del_doctype": "SPPB",
        "lead_baplie_atb_h": 22,
        "baplie_hour": 8,
        "arrival_month": 8,
        "arrival_dow": 2,
        "yard_block": r["assigned_block_id"],
    }
    req = urllib.request.Request(
        f"{ML}/predict/dwell-time",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp)


for r in rows:
    p = infer(r)
    db.execute(
        """UPDATE containers SET predicted_dwell_hours=?, predicted_p25_hours=?, predicted_p75_hours=?,
               predicted_p90_hours=?, ci_low_hours=?, ci_high_hours=?, predicted_cluster=?, risk_level=?, model_variant=?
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
            r["id"],
        ),
    )
db.commit()
print("diisi:", len(rows), "| masih NULL:", db.execute("SELECT COUNT(*) FROM containers WHERE predicted_p90_hours IS NULL").fetchone()[0])
