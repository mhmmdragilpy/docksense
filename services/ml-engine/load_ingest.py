"""Uji beban ingest: batch 5.000 (batas MAX_BATCH) berturut-turut.

Jalankan terhadap DB UJI:
    $env:DB_PATH = "...\\docksense-ui-test.db"; npx tsx src/app.ts
    python load_ingest.py
"""
import json
import random
import sqlite3
import sys
import time
import urllib.request

API = "http://127.0.0.1:4000"
DB = sys.argv[1] if len(sys.argv) > 1 else None
BATCH = 5000
ROUNDS = 2
rnd = random.Random(7)

lines = []


def kirim(tag: str) -> dict:
    items = [
        {
            "id": f"LOAD-{tag}-{i}",
            "containerNumber": f"MSKU{i:07d}",
            "isoCode": "20GP" if i % 2 else "40HC",
            "size": 20 if i % 2 else 40,
            "weightTon": round(5 + rnd.random() * 25, 1),
            "status": "STACKED",
            "ctrType": "DRY",
            "jobDelDoctype": "SPPB",
            "leadBaplieAtbHours": 22,
        }
        for i in range(BATCH)
    ]
    t0 = time.perf_counter()
    req = urllib.request.Request(
        f"{API}/api/containers/batch",
        data=json.dumps(items).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=1800) as r:
        body = json.load(r)
    dt = time.perf_counter() - t0
    row = {
        "batch": tag,
        "n": BATCH,
        "http": r.status,
        "wall_s": round(dt, 1),
        "per_1000_s": round(dt / (BATCH / 1000), 1),
        "inserted": body.get("inserted"),
        "unassigned": body.get("unassigned"),
        "ml_ms": body.get("mlLatencyMs"),
        "slotted": body.get("slotted"),
    }
    print(row)
    lines.append(row)
    return row


for k in range(ROUNDS):
    kirim(str(k + 1))

if DB:
    c = sqlite3.connect(DB)
    size_mb = round(__import__("os").path.getsize(DB) / 1e6, 1)
    print("containers:", c.execute("select count(*) from containers").fetchone()[0])
    print("prediction_log:", c.execute("select count(*) from prediction_log").fetchone()[0])
    print("manifest_uploads:", c.execute("select count(*) from manifest_uploads").fetchone()[0])
    print("db_mb:", size_mb)
    lines.append({"containers": c.execute("select count(*) from containers").fetchone()[0],
                  "prediction_log": c.execute("select count(*) from prediction_log").fetchone()[0],
                  "db_mb": size_mb})
    json.dump(lines, open("artifacts/experiments/load_ingest.json", "w"), indent=2)
    print("-> artifacts/experiments/load_ingest.json")
