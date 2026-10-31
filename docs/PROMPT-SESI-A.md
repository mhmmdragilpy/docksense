# Prompt Sesi A — Evaluasi Simulasi Re-handling Ensemble v3

> Salin seluruh isi blok di bawah ini ke sesi baru. Jangan ubah bagian "WAJIB DIBACA"
> dan "KRITERIA SELESAI" tanpa alasan kuat.

---

```
Kamu melanjutkan proyek TA "Dock-Sense" di
C:\Users\Mang Do-san\Documents\PROJECTS\docksense (Windows, PowerShell, tanpa git).

WAJIB DIBACA DULU (jangan mulai kode sebelum membaca semuanya):
1. docs/PLANNING-2.md  → BAGIAN 1 (Sesi A). Ini kontrak kerjamu.
2. docs/DATASET-RESEARCH.md §0 (konteks), §6B (hasil studi dataset).
3. services/ml-engine/RESULTS.md §3, §8, §9B, §9D (angka acuan + aturan model).
4. services/ml-engine/simulate.py (159 baris) dan services/ml-engine/allocation.py.
5. services/ml-engine/triage.py (fungsi classify, derive_thresholds).

TUGAS
Evaluasi apakah ensemble LGB+MLP (v3) menurunkan re-handling dibanding LightGBM
produksi, lalu ambil keputusan tertulis: ganti model atau tidak.

FAKTA YANG SUDAH TERBUKTI (jangan dihitung ulang, jangan dilanggar):
- Data: dataset inti 2021-08-01..2021-09-30, split within_period_split() 80/20
  → train 41.793, test 10.448 (deterministik, random_state=42).
- LightGBM quantile q50: MAE 25,05 h, rho 0,608, ±24h 66,1 %.
  Ensemble LGB+MLP q50    : MAE 24,13 h, rho 0,625, ±24h 68,0 % (Wilcoxon p=1,6e-19).
- Prediksi ensemble test: artifacts/experiments/ensemble/test_predictions.npz
  (kunci y_te, lgb_q25/q50/q75/q90, ens_q25/q50/q75/q90; urutan = urutan build_matrix(te)).
- Triage ensemble: rho label 0,570 vs LGB 0,560; label identik hanya 84,3 %
  (15,7 % kontainer berpindah zona) → inilah yang harus diuji dampaknya.
- Konformal ensemble: lebar ±90 = 65,90 j, coverage test 91,5 %.
- Kapasitas yard = DEFAULT_BLOCKS (13.344 TEU); pada n=8.000 memang ada unassigned.

YANG HARUS DIKERJAKAN (urutan):
A0. Verifikasi kondisi awal:
    cd services\ml-engine
    .\.venv\Scripts\python.exe -m pytest test_api.py -q      # harus 13 passed
    pastikan 5 file di artifacts\experiments\ensemble\ ada.
A1. Refaktor simulate.py: pisahkan simulate_docksense() menjadi
    simulate_with_quantiles(sample, blocks, quantiles: dict[str, np.ndarray], thresholds)
    yang TIDAK memanggil model (menerima vektor q25/q50/q75/q90 jadi).
    Perilaku lama (main) harus tetap sama; jangan ubah artifacts/simulation_report.json.
A2. Buat simulate_v3.py: 3 strategi pada sampel IDENTIK —
    static_manifest, lgb (produksi), ensemble (map case_id → indeks npz).
    Untuk kontainer non-test laporkan varian "hybrid" (kuantil LGB) terpisah,
    jangan dicampur diam-diam.
A3. Skenario: n ∈ {1000, 2000, 3000, 5000, 8000} × irisan {head, tail, acak(3 seed)}.
A4. Metrik per baris: rehandling_moves, per_container, unassigned,
    reduksi vs static, delta vs lgb (poin persen).
A5. Simpan ke artifacts/experiments/simulate_v3.json (JANGAN menimpa simulation_report.json).
A6. Notebook services/ml-engine/notebooks/08_rehandling_ensemble.ipynb yang memuat
    tabel + grafik + interpretasi. Eksekusi dulu sampai tanpa error.
A7. Update services/ml-engine/RESULTS.md §9E dan docs/DATASET-RESEARCH.md §6B.

KRITERIA "GANTI MODEL" (semua harus lulus; kalau gagal → tetap LightGBM):
1. MAE ensemble < MAE LGB dan rho tidak turun  (sudah terpenuhi di test set).
2. Reduksi re-handling ensemble ≥ reduksi LGB + 2,0 poin persen
   pada ≥ 3 dari 5 beban uji (setelah rata-rata 3 seed; laporkan sd).
3. unassigned tidak naik > 10 % relatif terhadap LGB.
4. Konformal tetap terkalibrasi (coverage 90 % ∈ [88, 92]).

ATURAN KERJA:
- Jangan klaim angka tanpa artefak JSON. Hitung re-handling SELALU dari exit_ts aktual
  (ts_unstack_to_truck), bukan dari label prediksi.
- YardAllocator harus dibuat ulang (kosong) untuk setiap strategi; urutan penempatan sama.
- Jangan menyentuh artefak produksi: metrics.json, triage_report.json, ews_eval.json,
  simulation_report.json, quantile_pre_arrival_strict.joblib.
- Jangan memakai dataset sintetis/PortWatch untuk training atau klaim akurasi.
- Jangan melatih ulang MLP (≈13 menit GPU) kecuali benar-benar perlu; pakai cache npz.
- PowerShell: hindari Tee-Object/redirect saat menjalankan python (bisa error pada sesi ini);
  jalankan langsung lalu `Select-Object -Last N`.
- Notebook: tulis .py bersih di temp → jadikan .ipynb via nbformat → eksekusi via
  nbclient (kernel docksense-ml, cwd = services/ml-engine). Matplotlib: set MPLBACKEND=Agg.

KELUARAN YANG DIMINTA:
1. simulate_v3.py + fungsi refaktor di simulate.py.
2. artifacts/experiments/simulate_v3.json.
3. notebooks/08_rehandling_ensemble.ipynb (sudah dieksekusi).
4. RESULTS.md §9E + docs/DATASET-RESEARCH.md diperbarui.
5. KEPUTUSAN TERTULIS di akhir jawaban: "ganti model" / "tetap LightGBM",
   dengan tabel angka pendukung dan alasan. Kalau tidak layak, tulis juga apa yang
   membuat ensemble tidak menang (mis. pergeseran label tidak mengubah urutan keluar).
6. Cek tidak ada proses python yatim: Get-CimInstance Win32_Process -Filter "Name='python.exe'".

Gaya jawaban: bahasa Indonesia, ringkas, langsung ke hasil. Sebut file & angka persisnya.
```

---

## Catatan pemakaian

| Hal | Detail |
|---|---|
| Estimasi waktu | 30–60 menit (tanpa melatih ulang model) |
| Blocker paling mungkin | pemetaan indeks `npz` ↔ `sample` (baca §1.4 PLANNING-2 dulu) |
| Jangan menyerah pada hasil negatif | "ensemble tidak menang" adalah hasil sah dan tetap harus ditulis |
| Lanjutan setelah sesi | bila keputusan = ganti model → Sesi C baru: ganti artefak `main.py` + uji API; bila tidak → Sesi B saja |
