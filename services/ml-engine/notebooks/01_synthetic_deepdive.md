# Deep-dive Dataset Sintetis (CC0) — apa yang bisa dipelajari

Dataset: `port-container-dwell-time-log` (databasesample.com, V1, **CC0**).
Sudah diunduh & di-join jadi `data/synthetic/synthetic_join.parquet` (499 kontainer +
10 kapal + 10 blok + 8 haulier). Hasil ETL: `data/synthetic/etl_synthetic_report.json`.

Yang akan dipelajari di sini:

1. **Kualitas generator**: apakah sintetis ini realistis, atau hanya angka acak berlabel?
2. **Struktur**: bagaimana dwell terpecah menjadi *pabean* → *haulage* → *gate-out*?
3. **Survival + censoring**: 50 kasus `in yard` dipakai sebagai contoh benar.
4. **Uji arsitektur**: skema ini menembus batas skema SQLite — apa yang harus ditambah.
5. **Verdikt**: apa yang sah dipakai di skripsi (dan kalimat apa yang harus ditulisnya).

> BUKAN instrument evaluasi akurasi. 499 baris sintetis ≠ representasi terminal nyata.
