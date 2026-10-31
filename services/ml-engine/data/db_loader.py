import sqlite3
import os
import sys

def get_db_path():
    current_dir = os.path.dirname(os.path.abspath(__file__))
    project_root = os.path.abspath(os.path.join(current_dir, "..", "..", ".."))
    return os.path.join(project_root, "docksense.db")

def load_containers_from_sqlite():
    db_path = get_db_path()
    if not os.path.exists(db_path):
        print(f"Error: Database tidak ditemukan pada {db_path}", file=sys.stderr)
        return []

    conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    
    query = """
        SELECT 
            id,
            container_number,
            iso_code,
            size,
            weight_ton,
            shipping_line,
            status,
            assigned_block_id,
            created_at
        FROM containers
    """
    cursor.execute(query)
    rows = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return rows

if __name__ == "__main__":
    rows = load_containers_from_sqlite()
    print("=== BUKTI AKSES BERSAMA DOCKSENSE.DB (PYTHON SQLITE3) ===")
    print(f"Total baris kontainer terdata: {len(rows)}")
    
    try:
        import pandas as pd
        df = pd.DataFrame(rows)
        print("\nSampel 5 baris pertama (Pandas DataFrame):")
        print(df.head())
    except ImportError:
        print("\n(Pandas belum terpasang di environment global, menampilkan via dict records):")
        for r in rows[:5]:
            print(f"  • ID: {r['id']} | No: {r['container_number']} | Size: {r['size']}ft | Block: {r['assigned_block_id']} | Status: {r['status']}")

    # Agregasi sederhana menggunakan Python murni
    block_counts = {}
    for r in rows:
        b = r.get("assigned_block_id") or "UNASSIGNED"
        block_counts[b] = block_counts.get(b, 0) + 1
    print("\nDistribusi kontainer per blok yard:")
    for b, count in block_counts.items():
        print(f"  • {b}: {count} kontainer")
