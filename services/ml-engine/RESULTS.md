# Dock-Sense — Pipeline ML: Hasil & Interpretasi

Status: **SELESAI (revisi 4, 29 Okt 2026)** — semua model dilatih dari dataset inti
`DATA/Dataset of Dwelling Time Process Fix.xlsx`.
Dokumen ini adalah sumber kebenaran untuk bab metodologi & hasil skripsi.

> Perubahan revisi 4: seluruh angka di §1–§6 disinkronkan dengan `artifacts/*.json`
> terbaru (target `DISCHARGE→TRUCK_OUT`, scope DRY 20/40, IQR 1,5, split within-period).
> Angka lama (mis. MAE 31,01) **dihapus** karena berasal dari konfigurasi sebelum
> penyelarasan proposal. Ringkasan kebijakan dataset: `docs/DATASET-RESEARCH.md`.

---

## 1. Dataset

| Tahap | Jumlah |
|---|---|
| Baris event mentah (xlsx, Sheet1, 12 kolom ber-atribut) | 952.069 |
| Baris event bersih (setelah `.strip()`, drop 54 baris invalid) | 952.015 |
| Kasus (kasus unik `case_id`) | 95.648 |
| Kasus valid (dwell > 0, < 60 hari) | 93.567 |
| Setelah scope proposal §1.5 (DRY 20/40 ft) | 83.422 |
| Setelah filter IQR 1,5 (proposal §3.4) | **78.594** |
| Periode latih stabil (ATB ≥ 2021-08-01) | 52.241 (split 80/20 → test 10.448) |

- Tersingkir: 2.060 negatif, 21 > 60 hari, 9.100 RFR, 756 TNK/FLT, 285 O/T/OVD,
  4.827 outlier atas IQR (batas atas 227,67 jam; pemotongan bawah 0).
- Dwell final: median 54,4 h · p90 143,6 h · p99 215,1 h.
- **Rezim bergeser**: median dwell Jun 75,0 h · Jul 83,8 h · Agu 46,0 h · Sep 38,1 h.
  Model final dilatih pada **2021-08 s/d 2021-09** karena split lintas periode membuat
  ρ turun drastis (drift rezim). Split `within_period` (80/20, periode test merata di
  Agustus–September) dipakai untuk semua angka di bawah.

### Temuan kualitas data (wajib disebut di laporan)

1. `"TRUCK_IN "` (trailing space) membuat 21 aktivitas jadi 22 → `.strip()`.
2. `GROSS` korup: 18.038 baris bernilai kg, bukan ton → dibagi 1.000 bila > 100.
3. **`CUSTOMS_DEL` dan `TRUCK_OUT` adalah tanggal booking, bukan timestamp fisik.**
   40 % `CUSTOMS_DEL` < `STACK`, 62 % `TRUCK_OUT` < `UNSTACK_TO_TRUCK`. Keduanya
   **tidak dipakai sebagai fitur** dan kolom turunannya di-null-kan bila negatif.
4. **Event `STACK` tidak membawa `YARD_BLOCK`/`YARD_SLOT`.** Atribut blok hanya terisi
   di baris `DISCHARGE`/`VESSEL_ATB`/`BAPLIE`; karena itu analisis occupancy di §7
   mengambil blok dari baris ber-atribut, bukan dari event `STACK`.
5. `JOB_PLP` di paper disebut `Job_Move_Yard_Pile_Up` (re-stack internal, 505 event).
6. File kerja lokal **identik** dengan Mendeley v2: nama & ukuran file sama
   (`Dataset of Dwelling Time Process Fix.xlsx`, 63.774.563 byte). Byte berbeda karena
   ekspor ulang xlsx; isi (952.069 baris × 12 atribut, 20 aktivitas) sama. Paper
   (Data in Brief 2024) mendeskripsikan **12 atribut** yang memang setara 12 kolom
   ber-atribut kita (kolom ke-13 file = kolom kosong akibat trailing comma), sehingga
   tidak ada `Posision`/`Role`/`cost`/`importir ID` tambahan.

---

## 2. Fitur (Opsi C — dua model + satu varian uji)

| Varian | Fitur | Use case |
|---|---|---|
| `pre_arrival_strict` | ctr_size, gross_ton, lead_baplie_atb_h, baplie_hour, arrival_month, arrival_dow, ctr_type, job_del_doctype | Keputusan sebelum bongkar (uji ketahanan penguji) |
| `pre_arrival` | + yard_block | Keputusan pakai rencana blok manifest |
| `post_discharge` | + discharge_hours | Re-stack setelah kontainer turun |

**Guard anti-leakage** di `features.py`: spec melempar `ValueError` bila fitur terlarang
dimasukkan (`customs_wait_hours`, `gate_wait_hours`, `has_red_flag_pib`, dst).

---

## 3. Hasil evaluasi — model median (test = 10.448 kontainer)

Baseline = median dwell data latih (konstan untuk semua kontainer).

| Varian | Model | RMSE | MAE | ρ | ±24 jam |
|---|---|---|---|---|---|
| — | baseline (median) | 47,46 | 34,31 | — | 46,2 % |
| `pre_arrival_strict` | **LightGBM** | **39,10** | **25,48** | **0,597** | **65,8 %** |
| `pre_arrival_strict` | XGBoost | 39,37 | 26,76 | 0,575 | 62,4 % |
| `pre_arrival_strict` | Ensemble (median) | 39,08 | 25,98 | 0,592 | 64,7 % |
| `pre_arrival` | LightGBM | 39,71 | 26,05 | 0,583 | 65,1 % |
| `post_discharge` | LightGBM | 38,72 | 25,54 | 0,606 | 64,9 % |

→ LightGBM mengalahkan baseline **25,7 % MAE** (34,31 → 25,48 jam) dan
ρ ≈ 0,60 cukup untuk memisahkan urutan fast/slow. Sumber: `artifacts/metrics.json`.

**Akurasi per bucket dwell (pre_arrival_strict, ensemble):**

| Bucket aktual | n | median aktual | median prediksi |
|---|---|---|---|
| ≤1 hari | 2.923 | 14,1 h | 31,0 h |
| 1–2 hari | 2.709 | 35,1 h | 39,5 h |
| 2–4 hari | 2.942 | 66,0 h | 57,5 h |
| 4–7 hari | 1.518 | 119,0 h | 67,7 h |
| 1–2 minggu | 356 | 193,1 h | 64,5 h |

Interpretasi jujur: model bagus memisahkan "cepat vs lambat", tetapi **under-predict
ekor panjang** (regresi ke median) — inilah alasan model kuantil dipakai.

> MAPE tidak dipakai sebagai metrik utama: median dwell 54 h dengan ekor panjang membuat
> nilai error relatif meledak untuk kontainer super-cepat; proposal §3.6 diganti WAPE /
> coverage interval (lihat §4). MAPE tetap tersimpan di `metrics.json` hanya untuk
> kelengkapan.

---

## 4. Interval konformal (split-conformal, OOF 5-fold)

| Tingkat | Lebar ± jam | Coverage empiris |
|---|---|---|
| 80 % | 39,70 | 80,42 % |
| 90 % | 61,34 | 90,04 % |
| 95 % | 89,25 | 95,04 % |

Respons API (`ci_low`, `ci_high`) memakai batas bawah q25 model dan batas atas
`median + 61,3 jam` (konformal 90 %), karena interval simetris memberi batas bawah
negatif — secara statistik benar, secara operasional tidak berguna.

---

## 5. Quantile LightGBM (`pre_arrival_strict`) — dasar triage & EWS

| Kuantil | Coverage | Pinball | MAE |
|---|---|---|---|
| q25 | 27,16 % | 8,59 | 29,30 h |
| q50 | 50,69 % | 12,53 | **25,05 h** |
| q75 | 73,81 % | 11,40 | 30,64 h |
| q90 | 87,77 % | 7,06 | 47,34 h |

q50: ρ = 0,608 · baseline MAE 34,31 h.
**Deteksi long-dwell (> 96 h) dengan q90:** recall **87,7 %**, precision 31,8 %,
49,5 % kontainer diberi warning. False positive lebih murah dari false negative
(salah blok = re-handling), jadi tuning ini disengaja.

**Median q90 per bucket aktual:** ≤1 hari 81 h · 1–2 hari 85 h · 2–4 hari 99 h ·
4–7 hari 126 h · 1–2 minggu 162 h. Hanya 43,5 % kontainer 1–2 minggu memberi q90 > 168 h —
ekor panjang tetap sulit; itulah sumber utama sisa error.

Sumber: `artifacts/quantile_report.json` (varian lain: `pre_arrival` q50 MAE 25,65,
ρ 0,594; `post_discharge` q50 MAE 25,20, ρ 0,618).

---

## 6. Triage operasional (FAST / MEDIUM / SLOW)

Ambang data-derived (distribusi prediksi pada test set periode stabil):
`fast_q50_h = 38,0` · `slow_q50_h = 74,0` · `slow_q90_h = 114,5` · `slow_median_min_h = 61,1`.

**Aturan: label ditentukan MEDIAN saja.** p90 hanya menaikkan level risiko
(LOW/MEDIUM/HIGH). Aturan OR lama melabeli SLOW kontainer q50 = 17 jam sehingga
kontainer cepat masuk blok penyangga — sudah dihapus.

| Label | n | Share | Dwell aktual median | Dwell aktual p90 | q50 pred median |
|---|---|---|---|---|---|
| FAST | 4.176 | 40,0 % | 23,7 h | 66,9 h | 27,1 h |
| MEDIUM | 3.345 | 32,0 % | 48,9 h | 112,4 h | 48,9 h |
| SLOW | 2.927 | 28,0 % | **83,8 h** | 157,4 h | 75,6 h |

Spearman(label vs dwell aktual) = **0,560**. Rasio median SLOW:FAST = **3,5×**.
Sumber: `artifacts/triage_report.json`, ambang di `triage_config.joblib`.

### Posisi K-Prototypes (bukan penentu label)

K-Prototypes (47.493 kontainer setelah IQR pada fitur klaster; fitur `ctr_size`,
`gross_ton`, `lead_baplie_atb_h`, `shipping_line`, `job_del_doctype`) **tidak**
memisahkan kontainer menurut waktu inap, melainkan menurut **ukuran & lead time**:

| Klaster | n | Share | Ukuran | Lead median | Dwell median | Dwell p90 |
|---|---|---|---|---|---|---|
| 0 | 19.487 | 41,0 % | 40 ft | 19,4 h | 39,1 h | 122,0 h |
| 1 | 16.931 | 35,7 % | 20 ft | 16,9 h | 46,9 h | 125,1 h |
| 2 | 11.075 | 23,3 % | 20 ft | **34,9 h** | 50,1 h | 122,9 h |

- **Pemilihan k:** pencarian k = 2…6 memberi silhouette **k=2 → 0,3997** (tertinggi),
  tetapi k=2 hanya menangkap polaritas ukuran 20 vs 40 ft. Karena solusi **k=3**
  seimbang (all klaster ≥ 23 %), k=3 dipakai agar tiga zona yard terpetakan langsung:
  FAST ← klaster 0, MEDIUM ← klaster 1, SLOW ← klaster 2. Silhouette k=3 = **0,2114**.
- Dwell median antar-klaster hanya beda **≤ 11 jam** (p90 hampir identik ~122–125 h),
  jauh di bawah ambang triage (FAST ≤ 38 h, SLOW > 61 h). Artinya klaster statis
  **tidak cukup** untuk menentukan FAST/MEDIUM/SLOW; label tetap dari model kuantil.
- Peran K-Prototypes di sistem: **profil zonasi** (kontainer sejenis dikumpulkan untuk
  efisiensi RTG) dan **pembanding** di bab analisis. Detail:
  `artifacts/kproto_report.json` (`k_search`, `silhouette_by_k`, `operational_zone_map`).

---

## 7. Evaluasi EWS okupansi (menutup proposal §3.6.2)

Implementasi: `ews_eval.py` → `artifacts/ews_eval.json`. Data: dataset inti, periode
evakuasi 2021-08-01 … 2021-09-30, 11 blok (≥ 1 % aktivitas), resolusi 1 jam.

**Prosedur**

1. Okupansi per blok per jam = kumulatif TEU `STACK` masuk − TEU `TRUCK_OUT` keluar
   (blok diambil dari baris ber-atribut, lihat §1 butir 4).
2. Kapasitas blok = puncak okupansi historis blok tersebut (dataset tidak memuat
   kapasitas riil); ambang 75 % / 85 % sama dengan `alerts/engine.ts`.
3. Ground truth: okupansi maksimum dalam (t, t+H] ≥ ambang, H ∈ {6, 12, 24} jam.
4. Proyeksi EWS: TEU tercatat pada t + Σ kedatangan "terlihat" × P(tetap di blok)
   (survival Kaplan-Meier `STACK→TRUCK_OUT` per blok awal × ukuran, keputusan P > 0,5),
   dikoreksi median bias 3 hari terakhir.
5. Pembanding **server-now** (engine saat ini, tanpa horizon) dan **oracle-arrivals**
   (mengetahui kedatangan pasti = batas atas).

**Hasil (ambang CRITICAL 85 %)**

| H | target positif | EWS P / R / F1 | server-now P / R / F1 | label sama dgn server-now | Lead EWS (median) |
|---|---|---|---|---|---|
| 6 h | 6,2 % | 0,33 / 0,24 / 0,28 | **1,00 / 0,72 / 0,83** | 98,2 % | 19 h (24/45 episode) |
| 12 h | 7,8 % | 0,42 / 0,24 / 0,30 | **1,00 / 0,57 / 0,72** | 96,6 % | 13 h (22/43) |
| 24 h | 10,8 % | 0,68 / 0,28 / 0,40 | **1,00 / 0,41 / 0,58** | 93,6 % | 2,5 h (18/40) |

Ambang WARNING 75 % (H = 24): EWS P 0,79 / R 0,35 / F1 0,48 vs server-now 1,00 / 0,49 / 0,66.

**Interpretasi jujur (wajib ditulis di bab hasil, bukan disembunyikan):**

- Pada data publik ini **proyeksi survival tidak mengalahkan "status sekarang"**:
  label target sangat persisten (87–98 % sama dengan kondisi sekarang), dan okupansi
  blok jarang turun drastis dalam 6–24 jam kecuali ditekan TRUCK_OUT — yang tidak
  terlihat dari BAPLIE. Akibat model sia-sia: banyak FP (EWS terlalu agresif).
- Nilai nyata EWS berbasis proyeksi muncul bila **jadwal kedatangan bisa dinanti**
  (BAPLIE/vessel schedule). Dataset publik tidak punya timestamp BAPLIE per kontainer
  dan tidak punya entitas kapal, sehingga kedatangan "terlihat" memakai STACK historis
  ala *oracle visibility* — angka ini **batas atas**, bukan kinerja operasional.
- Lead median server-now 12–24 jam untuk H = 24 berasal dari **definisi target**
  (kondisi sekarang sudah CRITICAL, kejadian dalam 24 jam juga CRITICAL), bukan dari
  kemampuan prediksi. Untuk klaim lead time, evaluasi harus memakai data dengan
  jadwal kapal (jalur data Pelindo, `docs/surat-pelindo.md`).

**Kesimpulan untuk proposal:** §3.6.2 (Confusion Matrix) sudah **terjawab**
(precision/recall/F1/lead time tersedia), dengan temuan bahwa EWS reaktif (server
saat ini) cukup baik untuk *deteksi*, sedangkan **prediksi proaktif** membutuhkan
data jadwal kapal/kepabeanan. Ini justru memperkuat rekomendasi data primer.

---

## 8. Simulasi re-handling (skenario + sensitivitas)

Proxy metrik: untuk setiap tumpukan, jumlah pasangan (bawah, atas) di mana kontainer
bawah keluar lebih dulu dari kontainer atas → atas harus diangkat.

| n | Sampel | Static | Dock-Sense | Reduksi | Unassigned |
|---|---|---|---|---|---|
| 1.000 | tail | 541 | 44 | **91,9 %** | 0 |
| 1.000 | head | 335 | 38 | 88,7 % | 0 |
| 2.000 | tail | 1.232 | 244 | 80,2 % | 0 |
| 2.000 | head | 683 | 315 | 53,9 % | 0 |
| 3.000 | tail | 1.894 | 507 | **73,2 %** | 0 |
| 3.000 | head | 973 | 499 | 48,7 % | 0 |
| 5.000 | tail | 3.097 | 1.561 | 49,6 % | 0 |
| 5.000 | head | 2.235 | 1.407 | 37,0 % | 0 |
| 8.000 | tail | 6.215 | 5.356 | 13,8 % | 184 |
| 8.000 | head | 5.253 | 4.950 | 5,8 % | 37 |

**Interpretasi jujur:** reduksi **37–73 %** pada beban realistis (1.000–5.000 kontainer
simultan). Pada 8.000 kontainer yard **kehabisan kapasitas** (184 unassigned) — prediksi
saja tidak cukup, kapasitas yard adalah constraint yang mengikat. Reduksi tinggi
terjadi karena baseline statis buta informasi dwell; inilah kontribusi utama Dock-Sense.

### Dekomposisi preprocessing (`artifacts/sensitivity.json`)

| Skenario | MAE | ρ | ±24 jam |
|---|---|---|---|
| A. STACK→TRUCK_OUT, tanpa IQR | 25,43 | 0,600 | 65,4 % |
| B. DISCHARGE→TRUCK_OUT, tanpa IQR | 25,48 | 0,597 | 65,8 % |
| C. DISCHARGE→TRUCK_OUT + IQR (final) | **21,93** | 0,600 | **68,5 %** |

Dampak perubahan target **+0,05 jam (netral)**; filter IQR **−3,55 jam**
(MAE 25,48 → 21,93). Catatan: angka 25,48 jam di §3 = skenario B (tanpa IQR) —
di situlah model utama dilatih (`load_cases`), sedangkan skenario C adalah varian
dengan outlier dibuang; sebut konteks skenario bila membandingkan keduanya.

---

## 9. Uji arsitektur dengan dataset sintetis (bukan akurasi)

Dataset sintetis `database-sample` (CC0, 499 kontainer + 10 kapal + 10 blok + 8 haulier)
**tidak** dipakai training (`check_synthetic.py` memverifikasi 0 overlap nomor
kontainer, dan parquet training hanya berisi DRY). Hasil pemeriksaan skema:

- Join 4 tabel: 499 baris × 27 kolom, semua foreign key cocok.
- 50 kasus (10,0 %) `in yard` → data tersensor dengan durasi observasi minimum 258 jam;
  siap dipakai survival bila skema sistem diperluas.
- Kontrak server (`routes.ts`) terpetakan 7/12: **gap** `id` (butuh tanggal masuk),
  `shippingLine`, `destinationPort`, `jobDelDoctype`, `leadBaplieAtbHours`.
- Field berharga yang **belum ada di SQLite**: `customs_status`, `customs_cleared_at`,
  `haulier_id`/`fleet_type`, `vessel_call_id`/`service`, zona & tinggi blok, label
  "censored".
- Alokator menerima 499 kontainer sintetis: 0 crash, 0 unassigned pada kapasitas kosong
  (label semua SLOW karena Februari 2026 di luar periode latih — konsekuensi wajar,
  bukan bug).

Sumber: `artifacts/synthetic_schema_check.json`, `data/synthetic/etl_synthetic_report.json`.

---

## 9A. Konteks publik yang berhasil diunduh (bukan training)

Uji akses lengkap: `docs/DATASET-RESEARCH.md` §2E, `artifacts/public_sources_probe.json`.

- **IMD PortWatch (HDX) — Indonesia Daily Port Activity**: CSV 34,3 MB, 276.741 baris
  harian, 97 pelabuhan, 2019-01-01 … 2026-10-23. Tanjung Priok: 2.853 baris harian →
  `data/public/tanjung_priok_portcalls_monthly.csv` (94 bulan).
  Jan–Sep 2021 (periode dataset inti): **2.970 port call kapal container**,
  impor container **8,61 juta ton**, ekspor container **4,65 juta ton**.
- **Pelindo — Laporan Kinerja Operasional** (publik, gambar): 6 slide diunduh
  (Okt 2025, Des 2025, Jan 2026, Jun 2026, Jul 2026, Agu 2026). Total Container
  seluruh terminal **≈ 1,13–1,18 juta TEU/bulan (2024–2025)**; angka per bulan dibaca
  manual ke `data/public/context_indicators.json` (wajib verifikasi ulang terhadap gambar).
- **Tidak bisa diunduh:** data TOS per kontainer Pelindo (portal pelanggan/login),
  HUBNET JSON/EXCEL (login), SIRUSA BPS (hanya metadata), Inaportnet (login).
- **BTS vessel dwell**: tersedia, tetapi unduhan otomatis gagal verifikasi SSL di Python
  → unduh manual via browser bila dibutuhkan.

Kegunaan: justifikasi skala yard & volume (bab pendahuluan) dan pembanding tren makro
(bab diskusi). **Tidak** dipakai sebagai fitur model.

---

## 9B. Eksperimen deep tabular GPU vs LightGBM (notebook 06)

Implementasi & angka lengkap: `notebooks/06_deep_tabular_gpu.ipynb` →
`artifacts/experiments/06_deep_tabular_gpu.json`. Data & split **sama** dengan §3
(PRE_STRICT, 41.793 train / 10.448 test), fitur tidak berubah, guard leakage aktif.

| Model | MAE | RMSE | ρ | ±24 jam | ΔMAE vs LGB |
|---|---|---|---|---|---|
| LightGBM L1 (produksi) | 25,48 | 39,10 | 0,597 | 65,8 % | — |
| MLP GPU (rata-rata 3 seed) | 25,11 | 38,93 | 0,588 | 66,6 % | −1,4 % |
| **Ensemble 50 % LGB + 50 % MLP** | **24,40** | **37,43** | **0,619** | **67,4 %** | **−4,2 %** |

- Konfigurasi MLP terbaik: one-hot kategori · hidden 512 · depth 4 · dropout 0,2 ·
  target `sqrt` · loss L1 · 300 epoch · lr 1e-3 cosine · batch 512
  (65–76 s/seed di RTX 2050; MLP lebar ≥ 256 **3–10× lebih cepat** di GPU, lihat §9C).
- **MLP sendiri tidak layak menggantikan LightGBM**: ρ turun 0,008 dan Wilcoxon
  antar-kontainer p = 0,85 (tidak signifikan).
- **Ensemble signifikan**: Wilcoxon p = 1,6 × 10⁻¹⁹, median selisih −0,40 jam/kontainer.
  Status: **kandidat varian v3** — belum dipakai produksi sampai konformal, triage, dan EWS
  dihitung ulang untuk ensemble.
- Batasan: MAE per bucket ekor tetap tinggi (p90 |error| ≈ 60 jam); tidak ada model yang
  memperbaiki ekor tanpa data kepabeanan.

---

## 9C. Lingkungan GPU (notebook 04–05)

- GPU: **NVIDIA RTX 2050, 4,29 GB, sm_86, 16 SM**; `torch 2.14.1+cu130`.
- GEMM: FP32 2,3 · TF32 3,6 · FP16 7,7 TFLOP/s.
- LightGBM: GPU **tidak tersedia** di wheel PyPI (harus kompilasi sendiri).
- XGBoost `device="cuda"`: **2–3× lebih lambat** dari CPU pada 42 ribu baris; MAE
  berbeda 0,06 jam (praktis sama).
- Torch MLP: GPU unggul ×1,2 (w=64) → ×3,3 (w=256) → ×10,4 (w=1024).
- Keputusan: tree booster tetap CPU; GPU khusus eksperimen deep tabular (§9B).

---

## 9D. Ensemble LGB+MLP: konformal, triage, dan EWS (NB 07)

Implementasi: `ensemble_v3.py` (MLP quantile GPU 3 seed/kuantil + konformal + triage) dan
`ews_v3.py` (EWS okupansi 3 moda proyeksi). Notebook: `notebooks/07_ews_ensemble.ipynb`.
Artefak: `artifacts/experiments/ensemble/{quantile_report_ens,triage_report_ens,ews_eval_ens,summary}.json` +
`artifacts/quantile_ensemble.joblib`. **Produksi tidak diubah.**

### Konformal (validasi tetap)

| Model | Lebar ±90 j | Coverage 80 % | 90 % | 95 % |
|---|---|---|---|---|
| LightGBM | 61,61 | 80,89 | 90,27 | 95,22 |
| Ensemble | 65,90 | 81,58 | 91,50 | 96,20 |

Interval ensemble ±4 jam lebih lebar (komponen MLP sedikit over-confident), coverage tetap
mendekati target → tidak ada penurunan kalibrasi.

### Triage

| | LightGBM | Ensemble |
|---|---|---|
| Ambang fast/slow q50 | 38,0 / 74,0 j | 36,9 / 78,1 j |
| Rasio median SLOW:FAST | 3,54× | 3,67× |
| ρ label–aktual | 0,560 | 0,570 |
| Share SLOW | 28,0 % | 27,9 % |
| Label identik dengan LGB | — | **84,3 %** |

±15,7 % kontainer berpindah zona bila model diganti — harus diuji di UI & dikomunikasikan.

### EWS okupansi (CRITICAL 85 %)

| H | EWS produksi F1 | ens *global* | ens *walk-forward* | ens *prediksi q90* | status sekarang F1 |
|---|---|---|---|---|---|
| 6 j | 0,28 | 0,28 | 0,31 | 0,70 | 0,83 |
| 12 j | 0,30 | 0,30 | 0,33 | 0,60 | 0,72 |
| 24 j | 0,40 | 0,40 | 0,40 | 0,47 | 0,58 |

- `global` identik dengan produksi (ΔF1 = 0): mengganti model quantile tidak mengubah jalur
  survival. **Klaim §7 tetap berlaku.**
- `walk-forward` (tanpa kebocoran, survival dihitung ulang dari trace yang keluar sebelum t)
  +0,02…+0,07 F1 — lebih baik dari produksi, namun masih di bawah deteksi reaktif.
- `prediksi q90` F1 0,47–0,70 dengan precision 0,97–0,99 = **batas atas**: hanya 20 %
  kontainer test yang punya prediksi; sisanya fallback survival. Membuktikan dwell
  per kontainer adalah informasi penentu, bukan bahwa sistem siap.

### Putusan

| Komponen | Putusan |
|---|---|
| Konformal ensemble | ✅ layak |
| Triage ensemble | ✅ kandidat varian v3 |
| EWS ensemble | ❌ belum terbukti; EWS produksi (reaktif + proyeksi survival) dipertahankan |

### Catatan teknis

- MLP quantile: 4 kuantil × 3 seed ≈ 63–89 s/seed di RTX 2050 (pinball loss, target diskalakan).
- Bug performa yang diperbaiki: `_survival_batch` (vectorized, 113 s → 1,9 s per blok).
- File `artifacts/experiments/ensemble/test_predictions.npz` menyimpan prediksi test
  (untuk reproduksi NB 07 tanpa melatih ulang).

---

## 9E. Simulasi re-handling: LightGBM vs ensemble v3 — **keputusan: tetap LightGBM**

Implementasi: `simulate_v3.py` → `artifacts/experiments/simulate_v3.json`;
notebook `notebooks/08_rehandling_ensemble.ipynb`. `artifacts/simulation_report.json`
(§8, produksi) **tidak disentuh**. Re-handling dihitung dari `exit_ts` aktual
(`ts_unstack_to_truck`), sampel identik untuk semua strategi, `YardAllocator` baru
per strategi, urutan penempatan = urutan `ts_stack`.

**Setup.** 10 muatan × (head, tail, acak seed 42/7/2026) × 3 strategi = 50 baris.
Kuantil LGB dari joblib produksi; kuantil ensemble dari `test_predictions.npz`
(10.448 kontainer test, urutan = urutan `y_te`). Ambang triage: LGB memakai
`triage_config.joblib` asli (fast/slow 38,0/74,0 j), ensemble memakai ambang
ensemble (36,9/78,1 j) — kontrol: kuantil q50 per sampel 36,3–38,8 j, jadi
perbedaan hasil bukan artefak ambang. Kapasitas yard di-skala (faktor
`ceil(n/2000)`, maks 4×) karena `DEFAULT_BLOCKS` (13.344 TEU) habis di n = 2.000.

**Fakta yang sudah terbukti (tidak dihitung ulang di sini):** train 41.793 / test
10.448 · MAE test ensemble **24,13 h** vs LGB quantile **25,05 h** · ρ **0,625** vs
**0,608** · label triage identik **84,3 %** · coverage konformal 90 % = **91,5 %**.

| n | reduksi static: LGB / ENS (test, rata-rata 3 seed) | ΔENS−LGB (pp) | unassigned LGB/ENS |
|---|---|---|---|
| 1.000 | 95,8 % / 94,6 % | −0,13 (sd 1,41) | 0 / 0 |
| 2.000 | 83,9 % / 86,1 % | +0,18 (sd 5,10) | 0 / 0 |
| 3.000–8.000 | 100 % / 100 % | 0,00 | 0 / 0 |

**Kegagalan struktural:** di n ≥ 3.000 re-handling = 0 untuk **ketiga** strategi.
`YardAllocator` menumpuk tumpukan tier-1/tier-2 lebih dulu, baru blok per label
membatasi; begitu kapasitas per blok cukup, strategi tidak lagi berpengaruh. Jadi
n = 1.000–2.000 satu-satunya fase yang membedakan model. Di fase itu, gerakan yang
tersisa 100 % berselisih keluar **< 24 jam** (`moves_lt_24h_pct`), yaitu ganti tier
cepat, bukan blokir panjang (`blocking_wait_cost` 0,0–5,8).

**Uji kriteria ganti model (PLANNING-2 §1.5):**

| Syarat | Hasil |
|---|---|
| 1. MAE < LGB dan ρ tidak turun (24,13 < 25,05; 0,625 > 0,608) | ✅ |
| 2. Reduksi ≥ LGB + 2 pp di ≥ 3 dari 5 beban | ❌ (maksimal 1 dari 5; sd antar-sampel 5,1 pp di n = 2.000) |
| 3. `unassigned` tidak naik > 10 % relatif | ✅ (0 vs 0) |
| 4. Konformal tetap terkalibrasi (91,5 % vs target 90 %) | ✅ |

**Keputusan: tetap LightGBM** (`quantile_pre_arrival_strict.joblib`). Ensemble v3
lebih akurat di prediksi tetapi **tidak lebih baik di keputusan penempatan**:
keunggulan besar di satu undian (n = 2.000 seed 42, +8,9 pp) dibalas kerugian di
undian lain (−2,1 pp), arah tidak konsisten, dan pada beban besar keduanya identik.

**Batasan yang wajib ditulis:**

- Kapasitas yard simulasi di-skala, bukan data kapasitas nyata. Dengan
  `DEFAULT_BLOCKS` apa adanya, n ≥ 2.000 membuat ~80 % kedatangan berakhir
  `UNASSIGNED` karena `YardAllocator.place` hanya mencoba 3 blok teratas
  (`[:3]`) dan itu sudah penuh — perilaku ini perlu diperbaiki terpisah bila
  simulasi mau dipakai untuk klaim kapasitas.
- Metrik gerakan adalah proxy; bobot 3/2/1 menurut selisih jam keluar bukan jam
  tunggu nyata. Versi jam tunggu (`blocking_wait_cost`) dilaporkan berdampingan.
- Varian hybrid: ~800 kontainer terakhir (28 & 30 Sep, tanpa `TRUCK_OUT` valid)
  tidak pernah masuk test → ensemble di sana = kuantil LGB.

---

## 10. Artefak

```
artifacts/
  quantile_pre_arrival_strict.joblib   ← dipakai API produksi (q25/50/75/90)
  quantile_pre_arrival.joblib
  quantile_post_discharge.joblib
  pre_arrival_strict.joblib            ← LGBM + XGB (ensemble, konformal)
  pre_arrival.joblib
  post_discharge.joblib
  kproto.pkl                           ← profil zonasi (k=3, silhouette 0,2114)
  triage_config.joblib                 ← ambang FAST/MEDIUM/SLOW
  allocation_config.json / allocation_sample.json
  model_card.json / metrics.json
  quantile_report.json / triage_report.json / kproto_report.json
  simulation_report.json / sensitivity.json
  ews_eval.json                        ← §7 (Confusion Matrix EWS)
  synthetic_schema_check.json          ← §9 (uji arsitektur, tanpa klaim akurasi)
  public_sources_probe.json            ← §9A (status akses sumber publik)
  experiments/06_deep_tabular_gpu.json ← §9B (MLP GPU vs LGB vs ensemble)
  experiments/ensemble/                ← §9D (konformal + triage + EWS ensemble)
  experiments/simulate_v3.json         ← §9E (re-handling LGB vs ensemble, + log)
  quantile_ensemble.joblib             ← konfigurasi ensemble v3 (belum dipakai API)
data/
  processed/                           ← ETL dataset inti
  synthetic/                           ← CSV asli + join parquet dataset sintetis
  public/                              ← PortWatch CSV, slide Pelindo, context_indicators.json
```

## 11. Perintah reproduksi

```powershell
cd services\ml-engine
.\.venv\Scripts\python.exe data\etl.py
.\.venv\Scripts\python.exe train.py --split within
.\.venv\Scripts\python.exe train_quantile.py --variant pre_arrival_strict
.\.venv\Scripts\python.exe train_quantile.py --variant pre_arrival
.\.venv\Scripts\python.exe train_quantile.py --variant post_discharge
.\.venv\Scripts\python.exe train_kproto.py
.\.venv\Scripts\python.exe triage.py
.\.venv\Scripts\python.exe allocation.py
.\.venv\Scripts\python.exe simulate.py
.\.venv\Scripts\python.exe sensitivity.py
.\.venv\Scripts\python.exe ews_eval.py
.\.venv\Scripts\python.exe data\etl_synthetic.py
.\.venv\Scripts\python.exe check_synthetic.py
.\.venv\Scripts\python.exe probe_public_sources.py
.\.venv\Scripts\python.exe data\etl_public_context.py
```

---

## 12. Integrasi produksi

| Lapisan | Status | Bukti |
|---|---|---|
| FastAPI ML engine | ✅ | 13 test pytest (`test_api.py`, 29 Okt 2026); `/predict/dwell-time`, `/predict/batch`, `/allocate`, `/model-info` |
| Ingest manifest (uji ulang 29 Okt 2026) | ✅ | 1 kontainer via `POST /api/containers/batch`: `unassigned` 0, `slotted` 1, `allocationNote` null, ML 351 ms; baris tersimpan `predictedDwellHours` 46,28 h, cluster MEDIUM, blok M, bay/row/tier 1/1/1 → terlihat di `/api/yard/slots?block=M` |
| EWS + dedupe | ✅ | alert CRITICAL sekali per blok+severity, auto-resolve saat NORMAL |
| Yard 2D | ✅ | kontainer tampil pada blok aktif (SVG, warna klaster, tooltip) |

### Batasan yang jujur

- Dataset hanya Jun–Sep 2021; model tidak divalidasi pada periode lain (drift rezim
  sudah terlihat: 84 h → 38 h median).
- Prediksi median kuat di ranking (ρ 0,60) tetapi lemah di nilai absolut (MAE 25 h);
  plafon realistis MAE 20–25 jam selama fitur pabean/haulier/konsignee tidak tersedia.
- Kapasitas yard (13.344 TEU) adalah constraint mengikat; pada beban > 8.000 kontainer
  sebagian tidak mendapat slot — sistem menandainya (`UNASSIGNED`), bukan menutupinya.
- EWS berbasis proyeksi belum terbukti mengalahkan deteksi reaktif pada data publik
  (§7); validasi sesungguhnya menunggu data jadwal kapal.
