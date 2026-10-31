"""Migrasi minimal DB lama -> skema sekarang (kolom/tabel yang ditambahkan sesudah 0000).

Idempoten. Tidak menambah kolom di luar `drizzle/0000_cold_gamma_corps.sql`.
    python fix_schema.py ../../docksense.db
"""
import sqlite3
import sys

STEPS = [
    "ALTER TABLE containers ADD COLUMN predicted_p25_hours real",
    "ALTER TABLE containers ADD COLUMN predicted_p75_hours real",
    "ALTER TABLE containers ADD COLUMN predicted_p90_hours real",
    "ALTER TABLE containers ADD COLUMN ci_low_hours real",
    "ALTER TABLE containers ADD COLUMN ci_high_hours real",
    "ALTER TABLE containers ADD COLUMN predicted_cluster text",
    "ALTER TABLE containers ADD COLUMN risk_level text",
    "ALTER TABLE containers ADD COLUMN model_variant text",
    "ALTER TABLE early_warning_alerts ADD COLUMN dedupe_key text",
    "ALTER TABLE early_warning_alerts ADD COLUMN resolved_at text",
    "UPDATE early_warning_alerts SET dedupe_key = block_id || ':' || severity WHERE dedupe_key IS NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS early_warning_alerts_dedupe_key_unique ON early_warning_alerts (dedupe_key)",
    "CREATE TABLE IF NOT EXISTS manifest_uploads (id integer PRIMARY KEY AUTOINCREMENT NOT NULL, manifest_key text NOT NULL, container_count integer NOT NULL, source text DEFAULT 'BAPLIE' NOT NULL, created_at text NOT NULL)",
    "CREATE UNIQUE INDEX IF NOT EXISTS manifest_uploads_manifest_key_unique ON manifest_uploads (manifest_key)",
    "CREATE TABLE IF NOT EXISTS prediction_log (id integer PRIMARY KEY AUTOINCREMENT NOT NULL, container_id text NOT NULL, variant text NOT NULL, model_version text NOT NULL, p25_hours real, median_hours real NOT NULL, p75_hours real, p90_hours real, ci_low_hours real, ci_high_hours real, cluster_label text NOT NULL, recommended_block text, actual_dwell_hours real, created_at text NOT NULL)",
    "CREATE INDEX IF NOT EXISTS idx_prediction_container ON prediction_log (container_id)",
]

if __name__ == "__main__":
    db = sqlite3.connect(sys.argv[1])
    for sql in STEPS:
        try:
            db.execute(sql)
            print("ok  ", sql[:70])
        except sqlite3.OperationalError as e:
            print("skip", sql[:70], "->", e)
    db.commit()
    cols = [r[1] for r in db.execute("PRAGMA table_info(containers)")]
    alrt = [r[1] for r in db.execute("PRAGMA table_info(early_warning_alerts)")]
    tabs = [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")]
    assert "predicted_p90_hours" in cols and "dedupe_key" in alrt and "resolved_at" in alrt
    assert {"prediction_log", "manifest_uploads"} <= set(tabs)
    print("schema ok")
