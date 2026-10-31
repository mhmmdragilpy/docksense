"""Bootstrap DB baru: skema + 10 blok yang selaras dengan allocation.py (DEFAULT_BLOCKS).

    python make_test_db.py ../../docksense.db      # DB kerja (kosong)
    python make_test_db.py $env:TEMP\\ui.db        # DB uji

Idempoten: bila tabel sudah ada, tidak menyentuh data.
"""
import pathlib
import sqlite3
import sys

DST = pathlib.Path(sys.argv[1])
fresh = not DST.exists()
c = sqlite3.connect(DST)
already = c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='yard_blocks'").fetchone()
if not already:
    schema = pathlib.Path(__file__).resolve().parents[2] / "apps" / "server" / "drizzle" / "0000_cold_gamma_corps.sql"
    for stmt in schema.read_text(encoding="utf-8").split("--> statement-breakpoint"):
        if stmt.strip():
            c.execute(stmt)

c.executemany(
    "INSERT OR IGNORE INTO yard_blocks (id,max_bays,max_rows,max_tiers,capacity_teu,warning_threshold_ratio,created_at)"
    " VALUES (?,?,?,?,?,?,datetime('now'))",
    [
        ("I", 40, 12, 4, 1920, 0.75),
        ("J", 40, 12, 4, 1920, 0.75),
        ("K", 36, 12, 4, 1728, 0.75),
        ("L", 36, 12, 4, 1728, 0.75),
        ("M", 32, 12, 4, 1536, 0.75),
        ("N", 24, 10, 4, 960, 0.75),
        ("O", 32, 10, 4, 1280, 0.75),
        ("P", 28, 10, 4, 1120, 0.75),
        ("YY", 16, 8, 4, 512, 0.75),
        ("Z", 20, 8, 4, 640, 0.75),
    ],
)
c.commit()
print(f"db: {DST} ({'baru' if fresh else 'ada'}) | blok: {c.execute('SELECT COUNT(*) FROM yard_blocks').fetchone()[0]}")
