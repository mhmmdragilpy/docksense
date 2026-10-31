"""Ekstrak indikator konteks publik yang bisa diunduh tanpa login.

Input:
  data/public/portwatch_indonesia.csv   (HDX/IMF PortWatch, 2019-01 .. terbaru)
  data/public/pelindo_ops_YYYY-MM.jpg    (laporan kinerja operasional Pelindo, gambar publik)

Output:
  data/public/context_indicators.json
  data/public/tanjung_priok_portcalls_monthly.csv

Yang diekstrak:
  - Tanjung Priok: port calls & volume impor/ekspor container per bulan (2019 .. now)
    -> pembanding level pelabuhan/makro untuk bab diskusi (bukan fitur model).
  - Pelindo: Total Container per bulan (nama blok di slide "Container Terminal
    Productivity"; nilai dibaca manual dari gambar publik, lihat CATATAN di bawah).

CATATAN AKURASI: angka Pelindo di sini dibaca dari grafik gambar (nilai per bulan
tertulis), dimasukkan manual ke dict PELINDO_CONTAINER_TEU. Siapa pun yang memakai file
ini wajib mengecek ulang terhadap gambar sumber di data/public/ sebelum dikutip di skripsi.
"""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

PUB = Path(__file__).resolve().parent / "public"
OUT = PUB / "context_indicators.json"

# Total Container (TEU) Pelindo seluruh terminal, dibaca dari grafik slide publik
# "Container Terminal Productivity" per bulan. None = belum dibaca / tidak jelas.
PELINDO_CONTAINER_TEU: dict[str, dict[str, float | None]] = {
    "pelindo_ops_2025-10.jpg": {
        "2024-01": 1_130_000, "2024-02": 1_024_000, "2024-03": 1_089_000, "2024-04": 1_101_000,
        "2024-05": 1_126_000, "2024-06": 1_102_000, "2024-07": 1_208_000, "2024-08": 1_226_000,
        "2024-09": 1_174_000, "2024-10": 1_156_000, "2024-11": 1_129_000, "2024-12": 1_174_000,
        "2025-01": 1_155_000, "2025-02": 1_056_000, "2025-03": 1_170_000, "2025-04": 1_201_000,
        "2025-05": 1_173_000, "2025-06": 1_144_000, "2025-07": 1_210_000, "2025-08": 1_202_000,
        "2025-09": 1_226_000, "2025-10": 1_251_000,
    },
}


def priok_monthly() -> dict:
    src = PUB / "portwatch_indonesia.csv"
    df = pd.read_csv(src)
    df = df[df["portname"] == "Tanjung Priok"].copy()
    df["date"] = pd.to_datetime(df["date"], utc=True)
    df["month"] = df["date"].dt.tz_localize(None).dt.to_period("M").astype(str)
    m = (
        df.groupby("month")
        .agg(
            portcalls=("portcalls", "sum"),
            portcalls_container=("portcalls_container", "sum"),
            import_container_t=("import_container", "sum"),
            export_container_t=("export_container", "sum"),
        )
        .reset_index()
    )
    m["import_minus_export_container_t"] = m["import_container_t"] - m["export_container_t"]
    out_csv = PUB / "tanjung_priok_portcalls_monthly.csv"
    m.to_csv(out_csv, index=False)

    r2021 = m[m["month"].str.startswith("2021-0")]   # Jan-Sep 2021 (periode dataset inti)
    return {
        "source": "HDX/IMF PortWatch - Indonesia Daily Port Activity",
        "url": "https://data.humdata.org/dataset/indonesia-daily-port-activity-data-and-shipment-estimates",
        "rows_daily": int(len(df)),
        "date_min": str(df["date"].min().date()),
        "date_max": str(df["date"].max().date()),
        "monthly_csv": out_csv.name,
        "months": int(len(m)),
        "latest_month": m.iloc[-1].to_dict() if len(m) else None,
        "triwulan_2021_jan_sep": {
            "portcalls": int(r2021["portcalls"].sum()),
            "portcalls_container": int(r2021["portcalls_container"].sum()),
            "import_container_t": round(float(r2021["import_container_t"].sum()), 1),
            "export_container_t": round(float(r2021["export_container_t"].sum()), 1),
        },
        "kolom_daily": df.columns.tolist(),
    }


def pelindo_container() -> dict:
    series = {}
    for fname, months in PELINDO_CONTAINER_TEU.items():
        if not (PUB / fname).exists():
            continue
        series[fname] = months
    if not series:
        return {"status": "gambar belum tersedia"}
    merged = {m: v for months in series.values() for m, v in months.items()}

    def avg(prefix: str) -> float | None:
        vals = [v for k, v in merged.items() if k.startswith(prefix) and v]
        return round(sum(vals) / len(vals), 0) if vals else None

    def quarter(year: str, months: tuple[int, ...]) -> float | None:
        vals = [merged.get(f"{year}-{m:02d}") for m in months]
        vals = [v for v in vals if v]
        return round(sum(vals) / len(vals), 0) if vals else None

    return {
        "source": "Pelindo - Laporan Kinerja Operasional (publik, gambar di data/public/)",
        "url": "https://pelindo.co.id/index.php/page/Operasional",
        "files": list(series),
        "months_available": sorted(merged),
        "monthly_total_container_teu": dict(sorted(merged.items())),
        "avg_total_container_teu": {
            "2024_q1": quarter("2024", (1, 2, 3)),
            "2024_q2": quarter("2024", (4, 5, 6)),
            "2024_q3": quarter("2024", (7, 8, 9)),
            "2024_q4": quarter("2024", (10, 11, 12)),
            "2024_ytd": avg("2024"),
            "2025_ytd": avg("2025"),
        },
        "accuracy_note": "Angka dibaca manual dari grafik gambar; verifikasi ulang sebelum dikutip.",
    }


def main() -> None:
    doc = {
        "tanjung_priok": priok_monthly(),
        "pelindo_container": pelindo_container(),
        "usage": "konteks & justifikasi skala (bab pendahuluan/diskusi); TIDAK dipakai training",
    }
    OUT.write_text(json.dumps(doc, indent=2, ensure_ascii=False))
    tp = doc["tanjung_priok"]
    print(f"Tanjung Priok: {tp['months']} bulan {tp['date_min']}..{tp['date_max']} "
          f"({tp['rows_daily']} baris harian) -> {tp['monthly_csv']}")
    print(f"  Jan-Sep 2021: {tp['triwulan_2021_jan_sep']}")
    pl = doc["pelindo_container"]
    print(f"Pelindo: {pl.get('files')} | avg TEU {pl.get('avg_total_container_teu')}")
    print(f"\nSaved -> {OUT}")


if __name__ == "__main__":
    main()
