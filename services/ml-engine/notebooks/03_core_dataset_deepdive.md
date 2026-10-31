# Deep-dive Dataset Inti (Mendeley, CC BY 4.0) — profil, kualitas, drift

Dataset inti adalah **satu-satunya** sumber angka model. Sebelum menyentuh training,
notebook ini memeriksa ulang apa yang dilaporkan `data/processed/etl_report.json`,
lalu menambah pemeriksaan yang belum ada:

1. Profil dwell & **gejala ekor panjang** (alasan pakai kuantil, bukan mean).
2. **Drift rezim** bulanan — kenapa evaluasi wajib *within-period*.
3. **Guard anti-leakage** di `features.py` benar-benar menolak fitur terlarang.
4. Kandidat fitur **aman tambahan** yang bisa diuji tanpa melanggar kaidah.
5. Ringkasan risiko data antara **gap sintetis vs fitur inti** (jembatan §0.6).

Sumber: `data/processed/cases_wide.parquet` (hasil `data/etl.py`), 78.594 kasus final.
