# THESIS-MEMORY.md — Single Source of Truth Tugas Akhir S-1 DockSense

> **ATURAN KERAS ANTI-HALUSINASI & KEPUTUSAN RESMI SIDANG TA:**
> 1. **Bentuk Karya & Jalur Resmi:** Karya ini adalah **Tugas Akhir (S-1 Informatika)** — **BUKAN Tesis (S-2)**. Jalur kelulusan resmi yang dipilih adalah **Jalur Sidang TA Reguler** (**TIDAK jadi mengikuti conference / publikasi EDAS** karena batas waktu yudisium). Format dokumen laporan cukup **Buku Tugas Akhir FIF 2025** sesuai `Persiapan_Sidang TA/TEMPLATE BUKU TA FIF.pdf` dan `20250310_SK Dekan_Panduan TA FIF 2025_v4.pdf` (`SK Dekan No. 67/AKD09/IF-DEK/2025`).
> 2. **Setiap angka, nama variabel, persamaan, dan klaim performa pada Buku TA (`Proposal_Siap_Compile/`), PPT Sidang TA, dan Log Bimbingan WAJIB cocok 100% dengan dokumen ini atau berkas JSON sumbernya.**
> 3. **Dilarang menebak atau membulatkan ulang angka di luar sumber.** Jika butuh metrik yang tidak tercantum di sini, baca langsung berkas JSON di `services/ml-engine/artifacts/` atau jalankan skrip verifikasi.
> 4. **Dilarang mencampur 2 eksperimen yang berbeda:**
>    - **Eksperimen A (Offline DES 5-Window Benchmark):** `services/ml-engine/artifacts/benchmark_rehandling.json` (`1.000 / 2.000 / 3.000` kontainer, YOR puncak `75% / 80% / 85%`, 4 strategi + Oracle).
>    - **Eksperimen B (Online 3D Interactive Simulator + ISO 668):** `apps/server/src/modules/simulation/planner.ts` (`50 / 250 / 510 / 3.477 / 3.431` kontainer riil, Manual FIFO vs XGBoost vs LightGBM + Antrean Overflow).
> 5. **Isolasi Identitas:** Karya ini adalah **Tugas Akhir S-1 Muhammad Ragil (NIM `103012300015`)**, S-1 Informatika, Fakultas Informatika, **Universitas Telkom (Bandung)** — JANGAN pernah menyebutnya "Tesis" dan JANGAN pernah menggunakan identitas/universitas dari skill global lain.

---

## 1. Identitas Resmi Tugas Akhir S-1 (Jalur Sidang Reguler)

- **Bentuk Karya & Jalur:** **Buku Tugas Akhir (S-1)** · **Jalur Sidang TA Reguler** (Conference / Paper IEEE / EDAS **ditunda/tidak diikuti**).
- **Nomor SK TA:** `1234/AKD9/IF-DEK/2026` (Ditetapkan: `06 November 2026`; Masa berlaku: `14 September 2026` s.d. `13 Maret 2027`).
- **Batas Akhir Pengumpulan Buku TA:** `15 Desember 2026`.
- **Penulis:** Muhammad Ragil (`103012300015`, `mhmmdragil@student.telkomuniversity.ac.id`)
- **Kelas / Prodi / Fakultas / Kampus:** `IF-47-SEAL.01` · Program Studi S-1 Informatika · Kelompok Keahlian Rekayasa Perangkat Lunak dan Data · Fakultas Informatika · **Universitas Telkom, Bandung** (`2026`)
- **Pembimbing I:** Eko Darwiyanto, S.T., M.T. (NIP `13680041`, `ekodarwiyanto@telkomuniversity.ac.id`)
- **Pembimbing II:** I Gede Manggala Putra, S.Kom., M.Kom. (NIP `24950017`, `igedemanggalaputra@telkomuniversity.ac.id`)
- **Ketua Program Studi S-1 Informatika:** Assoc. Prof. Dr. Mahmud Dwi Sulistiyo, S.T., M.T. (NIP `13880017`)
- **Judul TA (ID):** *Pengembangan Aplikasi Peringatan Dini dan Rekomendasi Penataan Peti Kemas Menggunakan XGBoost, LightGBM, dan K-Prototypes*
- **Judul TA (EN):** *Development of Early Warning and Container Storage Recommendation Application Using XGBoost, LightGBM, and K-Prototypes*
- **Lokasi Dokumen Resmi:**
  - **Buku TA Final (Template FIF 2025, 60 hal., 0 error, TTD HD PB1/PB2/Mahasiswa terpasang):** `Proposal_Siap_Compile/Buku_TA_103012300015_Muhammad_Ragil.pdf` (sumber LaTeX: `Proposal_Siap_Compile/main.tex`, `Cover.tex`, `Lembar-Pengesahan.tex`, `Lembar-Orisinalitas.tex`, `Abstrak-Indo.tex`, `Abstrak-Eng.tex`, `Kata-Pengantar.tex`, `Ucapan-Terima-Kasih.tex`, `Daftar-Singkatan.tex`, `Pendahuluan.tex`, `Kajian-Pustaka.tex`, `Metodologi.tex`, `Hasil-dan-Pembahasan.tex`, `Kesimpulan-dan-Saran.tex`, `Lampiran.tex`, `References.bib`)
  - **Dokumen Panduan & Persiapan Sidang:** `Persiapan_Sidang TA/` (`20250310_SK Dekan_Panduan TA FIF 2025_v4.pdf`, `TEMPLATE BUKU TA FIF.pdf`, `SURAT PERNYATAAN SIDANG TUGAS AKHIR.pdf`, `LOG_BIMBINGAN_16_PEKAN_SIPETA_IGRACIAS.md`, `log_bimbingan_16_pekan.csv`)
  - **Arsip Paper IEEE (ditunda / tidak disubmit):** `Paper_IEEE/`
  - **Glosarium & Daftar Singkatan standar:** `docs/GLOSARIUM-DOCKSENSE.md`
  - **Panduan Sistem Desain UI:** `.interface-design/system.md`

---

## 2. Dataset & Firewall Anti-Data-Leakage

- **Sumber Dataset:** Dataset operasional terminal peti kemas Indonesia (Mendeley Data, CC BY 4.0), jendela observasi **`2021-08-01` s.d. `2021-09-30`**.
- **Jumlah Kasus Terverifikasi (`model_comparison.json`):**
  - Total sampel regresi: **`52.241` kontainer** (`n_train = 41.793` [80%], `n_test = 10.448` [20%], split *within-period* 80/20 + **5-Fold Cross-Validation**).
  - Sampel K-Prototypes (dengan `predicted_dwell_h`): **`46.728`** (setelah pembersihan **`5.513`** outlier IQR).
  - Sampel Ablation A K-Prototypes (tanpa dwell): **`47.493`**.
  - Evaluasi EWS historis (`ews_eval.json`): **`15.851` langkah per jam** (`step_h = 1`, `2021-08-01` s.d. `2021-09-30`).
- **8 Fitur Pre-Arrival Strict (Murni Manifes BAPLIE, Bebas Leakage):**
  1. `ctr_size` (20/40 ft)
  2. `gross_ton` (berat kotor, ton)
  3. `lead_baplie_atb_h` (selisih waktu BAPLIE ke ATB sandar, jam)
  4. `baplie_hour` (jam kedatangan BAPLIE, 0–23)
  5. `arrival_month` (bulan kedatangan)
  6. `arrival_dow` (hari dalam pekan, 0–6)
  7. `ctr_type` (`DRY`, `RFR`, `TNK`, `O/T`, `OVD`, `FLT`)
  8. `job_del_doctype` (`SPPB`, `BC23`, `LAIN2`, `BCF26`, `PLP`, `LELANG`, `TMBLU`, `NNMITA`)
- **Firewall Anti-Leakage:** Kolom aktual masa depan (`actualDwellHours`, `actualStackDwellHours`, `actualExitAt` / `ts_unstack`) **dikarantina penuh** — tidak pernah masuk ke `toMlInput()` maupun inferensi ML, hanya dipakai pasca-prediksi untuk validasi *re-handling* aktual.

---

## 3. Metrik Machine Learning Terverifikasi (Dari `services/ml-engine/artifacts/`)

### 3.1 Komparasi Regresi LightGBM vs XGBoost (`model_comparison.json` & `metrics.json`)
Varian utama (`pre_arrival_strict`, 8 fitur manifes murni, `n_test = 10.448`):

| Model | Test MAE (jam) | Test RMSE (jam) | WAPE (%) | Spearman $\rho$ | Within $\pm 24$h (%) | Within $\pm 12$h (%) | 5-Fold CV MAE (Mean $\pm$ SD) | 5-Fold CV RMSE (Mean $\pm$ SD) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **LightGBM (L1)** | **25,477** | **39,101** | **44,91** | **0,5968** | **65,76** | **41,75** | **25,783 $\pm$ 0,278** | **39,362 $\pm$ 0,622** |
| **XGBoost (L1)** | 26,761 | 39,365 | 47,17 | 0,5752 | 62,44 | 36,52 | 27,088 $\pm$ 0,243 | 39,715 $\pm$ 0,558 |
| Ensemble Median | 25,983 | 39,081 | 45,80 | 0,5919 | 64,67 | 39,05 | — | — |
| Baseline Median | 34,314 | 47,457 | 60,49 | — | 46,23 | 22,84 | — | — |

- **Uji Signifikansi Wilcoxon Signed-Rank (`|err_LGB|` vs `|err_XGB|`, $n=10.448$):**
  - Statistik $W = 21.266.811$, **$p = 4{,}54 \times 10^{-85}$** (signifikan pada $\alpha = 0{,}05$).
  - $\Delta\text{MAE} = -1{,}284\text{ jam}$, $\Delta\text{RMSE} = -0{,}264\text{ jam}$, $\Delta\rho = +0{,}0216$.
  - **LightGBM Win Rate:** **`57,7%`** vs XGBoost **`42,3%`** dari kontainer uji.
- **Top Feature Importance LightGBM (`pre_arrival_strict`):**
  1. `lead_baplie_atb_h` (`35,48%`)
  2. `gross_ton` (`26,35%`)
  3. `baplie_hour` (`16,19%`)
  4. `arrival_dow` (`13,68%`)
  5. `ctr_size` (`3,39%`), `arrival_month` (`2,69%`), `job_del_doctype` (`2,22%`).
- **Varian Tambahan (`metrics.json`):**
  - `pre_arrival` (+ rencana `yard_block`): LGB MAE `26,045`h, RMSE `39,707`h, $\rho = 0{,}5832$ vs XGB MAE `27,044`h, RMSE `39,651`h, $\rho = 0{,}5685$.
  - `post_discharge` (+ `discharge_hours` & `yard_block`): LGB MAE `25,543`h, RMSE `38,723`h, $\rho = 0{,}6061$ vs XGB MAE `26,344`h, RMSE `38,589`h, $\rho = 0{,}5944$.

### 3.2 Regresi Kuantil & Conformal Prediction (`quantile_report.json` & `metrics.json`)
- **LightGBM Quantile (`pre_arrival_strict`):**
  - `q50` (median): MAE **`25,05` jam**, Spearman $\rho = \mathbf{0{,}6084}$, coverage `50,69%`, pinball `12,526`.
  - `q25`: coverage `27,16%`, pinball `8,59`. `q75`: coverage `73,81%`, pinball `11,401`. `q90`: coverage `87,77%`, pinball `7,064`.
  - **Long-dwell recall (`q90 > 96h`):** **`87,67%`** (precision `31,75%`).
- **Conformal Prediction Interval (`pre_arrival_strict`):**
  - 95%: $\pm 89{,}245\text{ jam}$ (cakupan empiris `95,04%`).
  - **90%:** **$\pm 61{,}344\text{ jam}$** (cakupan empiris **`90,04%`**).
  - 80%: $\pm 39{,}703\text{ jam}$ (cakupan empiris `80,42%`).

### 3.3 Klasterisasi K-Prototypes & Studi Ablasi (`kproto_report.json`)
- **Konfigurasi Terpilih:** **$k = 3$**, $\gamma = 0{,}525$, fitur numerik `[predicted_dwell_h, gross_ton, ctr_size, lead_baplie_atb_h]` + kategorik `[shipping_line, job_del_doctype]`.
- **Hasil Uji Ablasi (Membuktikan Peran Krusial Prediksi Dwell Time):**
  - **Ablation A (Tanpa `predicted_dwell_h`, fisik murni, $n=47.493$):** Silhouette `0,2114`, median dwell antar-klaster `[39,11; 46,90; 50,13]` jam (**spread hanya `11,02` jam**), Spearman vs dwell aktual hanya **`0,1495`**.
  - **Ablation B / Utama (Dengan `predicted_dwell_h`, $n=46.728$):** Silhouette **`0,1334`**, median dwell aktual antar-klaster **`[26,04; 37,13; 76,31]` jam** (**spread `50,27` jam** — naik 4,56×!), Spearman vs dwell aktual **`0,4510`** (naik 3×!).
- **Profil 3 Zona Operasional:**
  - **C0 · FAST (Zona Cepat):** `15.322` unit (`32,79%`), median dwell aktual `26,04` jam (prediksi `29,22` jam), dominan `40ft` (`92,2%`), blok rekomendasi `I, J, K`, tier atas (`T3–T4`) dekat gate.
  - **C1 · MEDIUM (Zona Sedang):** `16.525` unit (`35,36%`), median dwell aktual `37,13` jam (prediksi `39,51` jam), blok rekomendasi `L, M, O`, tier menengah (`T2–T3`).
  - **C2 · SLOW (Zona Penyangga):** `14.881` unit (`31,85%`), median dwell aktual `76,31` jam (prediksi `69,91` jam), blok rekomendasi `P, N, Z, YY`, tier dasar (`T1–T2`).

### 3.4 Evaluasi EWS Historis (`ews_eval.json`, 15.851 langkah/jam)
| Skenario EWS | TP | FP | FN | TN | Precision | Recall | F1 | Episodes Alert / Total | Median Lead Time |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| WARNING 75% · H=6j | 815 | 959 | 1.805 | 12.272 | 0,4594 | 0,3111 | 0,3710 | 58 / 90 | 20,0 jam |
| WARNING 75% · H=12j | 986 | 788 | 2.156 | 11.921 | 0,5558 | 0,3138 | 0,4011 | 54 / 84 | 13,5 jam |
| WARNING 75% · H=24j | 1.408 | 366 | 2.673 | 11.404 | **0,7937** | 0,3450 | **0,4810** | 35 / 76 | 4,0 jam |
| CRITICAL 85% · H=6j | 235 | 477 | 744 | 14.395 | 0,3301 | 0,2400 | 0,2779 | 24 / 45 | 19,0 jam |
| CRITICAL 85% · H=12j | 296 | 416 | 938 | 14.201 | 0,4157 | 0,2399 | 0,3042 | 22 / 43 | 13,0 jam |
| CRITICAL 85% · H=24j | 485 | 227 | 1.231 | 13.908 | **0,6812** | 0,2826 | **0,3995** | 18 / 40 | 2,5 jam |

### 3.5 Eksperimen A — Offline DES Benchmark 5 Jendela (`benchmark_rehandling.json`)
Simulasi kejadian diskrit (*Discrete Event Simulation*) kapasitas identik (10 blok, 4 tier, rata-rata 5 jendela kontigu):

| Beban & Puncak YOR | Manual Static (moves) | K-Proto Fisik (moves / vs Static) | K-Proto + Dwell (moves / vs Static / vs Fisik) | Quantile Triage LGB (moves / vs Static / vs Fisik) | Oracle Upper Bound |
|---|---:|---:|---:|---:|---:|
| **1.000 ctr (YOR 75%)** | 514,4 $\pm$ 13,0 (`0,514/ctr`) | 564,8 (`+9,80%` lebih buruk) | 463,2 (**−9,95%** / −17,99%) | **444,4** (**−13,61%** / −21,32%) | 38,4 (−92,53%) |
| **2.000 ctr (YOR 80%)** | 1.248,8 $\pm$ 73,3 (`0,624/ctr`) | 1.298,0 (`+3,94%` lebih buruk) | **972,6** (**−22,12%** / −25,07%) | 1.008,2 (**−19,27%** / −22,33%) | 122,0 (−90,23%) |
| **3.000 ctr (YOR 85%)** | 1.997,4 $\pm$ 197,7 (`0,666/ctr`) | 2.058,0 (`+3,03%` lebih buruk) | **1.579,4** (**−20,93%** / −23,26%) | 1.644,4 (**−17,67%** / −20,10%) | 197,4 (−90,12%) |

> **Poin Kunci Ilmiah:** K-Prototypes fisik murni (*tanpa* estimasi dwell time) justru **meningkatkan** *re-handling* `+3,0%` s.d. `+9,8%` dibanding penempatan manual statis! Integrasi prediksi dwell time LightGBM menurunkannya secara konsisten **`13,6%` hingga `22,1%`**.

---

## 4. Delta Revisi Terbaru (WAJIB Masuk Buku TA & Paper Terbaru!)

Seluruh peningkatan implementasi pasca-bimbingan dengan Pembimbing 1 (Pak Eko Darwiyanto) yang **belum ada di draft lama** (`Final_TA` & `DockSense_IEEE_Paper.pdf`) dan WAJIB didokumentasikan pada Bab III (Metodologi/Perancangan), Bab IV (Implementasi & Pengujian), Bab V (Kesimpulan), serta Paper IEEE terbaru:

1. **Dasar Data & Logika Manual Planner FIFO Berbasis Timestamp Nyata (`planner.ts` & `export_simulation_presets.py`):**
   - Menjawab pertanyaan: *"Bagaimana Manual FIFO terbentuk dan berdasarkan data apa?"*
   - Urutan Manual FIFO disusun secara kronologis dari timestamp nyata dataset Mendeley dengan dua basis yang dapat dibandingkan langsung: **`ts_stack`** (urutan kedatangan fisik RTG, default) dan **`ts_vessel_atb`** (urutan waktu sandar kapal), didahului kontainer eksisting **`IN_YARD`** sebelum gelombang tiba (`ARRIVING`) dan menunggu bongkar (`WAITING_DISCHARGE`).
   - Penempatan dijalankan secara *online sequential* (satu per satu mengikuti urutan tiba), bukan *batch sorting* di masa depan.
2. **Skala Pengujian Fleksibel 50 → 3.477 Kontainer & Bukti Kasus Nyata 1–2 Hari (`apps/server/data/presets/index.json`):**
   - Menjawab pertanyaan: *"Kenapa simulasi cuma 50? Ada tidak kasus 1–2 hari yang terdaftar menunggu? Kapasitas berapa?"*
   - Tersedia **5 preset riil** dari `cases_wide.parquet` + unggah CSV/JSON bebas:
     1. `quick_50`: 50 unit (78 TEU, 7 perusahaan, default 114 TEU / tight 54 TEU)
     2. `shift_250`: 250 unit (498 TEU, 1 shift, 43 perusahaan, default 620 TEU)
     3. `block_l_day1`: **510 unit** (766 TEU, 1 hari Blok L: **`335 IN_YARD + 100 ARRIVING + 75 WAITING_DISCHARGE`**, default 768 TEU / tight 600 TEU)
     4. `terminal_day1_sep09`: **3.477 unit** (5.110 TEU, 1 hari penuh 10 blok: **`2.426 IN_YARD + 361 ARRIVING + 690 WAITING_DISCHARGE`**, kapasitas terkalibrasi **`5.592 TEU`**)
     5. `peak_2day_sep03_04`: **3.431 unit** (5.535 TEU, puncak 48 jam 3–4 Sep 2021: `2.397 ARRIVING + 1.034 WAITING_DISCHARGE`, default 5.200 TEU)
   - **Kalibrasi 3 Profil Kapasitas Produksi (`presets.ts`):** `mendeley_calibrated` (**5.592 TEU**, 10 blok RTG 6×4 selaras puncak historis 5.513 TEU), `demo_tight` (**1.004 TEU** untuk demo overflow batch kecil), `legacy_full` (**13.344 TEU** kapasitas teoretis total terminal).
3. **Standar Keselamatan Penumpukan Vertikal ISO 668 (`0` Pelanggaran 40ft di atas 20ft):**
   - Menjawab koreksi dosen/user: *"Kontainer 40ft secara fisik dan keselamatan tidak boleh ditumpuk di atas 20ft."*
   - Setiap kolom `(bay, row)` mengunci ukuran homogen (`20ft` atau `40ft`) disertai *empty-stack reservation guard* agar ukuran 20ft dan 40ft tidak saling menghabiskan slot kosong.
   - Terverifikasi **`0` pelanggaran** di seluruh 3 algoritma (Manual FIFO, XGBoost, LightGBM), seluruh 5 preset, dan seluruh slot DB (`verify_iso668.py` PASS).
4. **Eksperimen B — Hasil Benchmark Simulasi Online 3D + ISO 668 Terverifikasi (`verify_iso668.py`):**

| Skenario Preset (Mode Kapasitas) | Placed / Queued | Mixed 40/20 Violations | Re-handling Aktual: Manual FIFO | Re-handling Aktual: XGBoost | Re-handling Aktual: LightGBM |
|---|---:|---:|---:|---:|---:|
| `quick_50` (`safe`) | 50 / 0 | **0 / 0 / 0** | 23× | 26× | **20×** |
| `quick_50` (`overflow`) | 33 / 17 | **0 / 0 / 0** | 13× | 12× | 17× |
| `shift_250` (`warning`) | 250 / 0 | **0 / 0 / 0** | 169× | **141×** | 156× |
| `block_l_day1` (`768 TEU`) | 510 / 0 | **0 / 0 / 0** | 343× | 361× | **236×** (−31,2%) |
| `block_l_day1` (`overflow 600 TEU`) | 389 / 121 | **0 / 0 / 0** | 303× | 275× | **258×** (−14,9%) |
| `terminal_day1_sep09` (`5.592 TEU`) | 3.477 / 0 | **0 / 0 / 0** | 3.063× | 2.239× | **2.006×** (−34,5%) |
| `peak_2day_sep03_04` (`5.200 TEU`) | 3.164 / 267 | **0 / 0 / 0** | 2.406× | 1.790× | **1.605×** (−33,3%) |

5. **Peningkatan EWS Dual-Mode + Daftar Antrean Overflow Persisten (`QUEUED`):**
   - Memisahkan status fisik `STACKED` vs gelombang masuk `PRE_ARRIVAL` + `QUEUED` (bebas *double-counting* TEU).
   - Menambahkan tingkat severitas **`OVERFLOW` (>100%)** di atas `WARNING` ($\ge 75\%$) dan `CRITICAL` ($\ge 85\%$), auto-resolve severitas lama, dan proyeksi gelombang masuk (+3/6/12/24/48 jam) sehingga `rising` mendeteksi lonjakan sebelum blok penuh.
   - Kontainer berlebih disimpan persisten di tabel `containers` dengan `status = 'QUEUED'`, `queued_at`, `queue_reason`, divisualisasikan pada **Zona Antrean Overflow 3D merah** di samping Gate #1, dapat diekspor ke CSV, dan dipromosikan otomatis ke blok kosong lewat `POST /api/yard/queue/dispatch`.
   - Dukungan *deploy* 10 blok penuh (`scope: 'TERMINAL_10_BLOCKS'`) menyebarkan 3.477 kontainer ke seluruh 10 blok (`I, J, K, L, M, O, P, N, Z, YY`) dengan `0` pelanggaran ISO 668.
6. **Upgrade Interaktivitas & UI/UX Digital Twin 3D:**
   - **Adaptive Hybrid 3D (`InstancedMesh` + Hero-LOD):** menjaga render WebGL halus (60 FPS) dari 50 hingga 3.477 kontainer.
   - **Mode *Susun Dari Kosong (1 per 1)*:** animasi penempatan RTG bertahap `0 → N` dengan kontrol Putar/Jeda (`Space`), `-1/+1` (`←`/`→`), kecepatan `1/2/6/18 dtk`, narasi alasan algoritma langsung, dan `ThresholdMeter` okupansi live (tanda 75%/85%).
   - **Pelacakan Multi-Perusahaan & Nomor Unik BIC:** pencarian BIC lintas blok (`Ctrl+K` Command Palette & halaman Yard), filter pesanan per perusahaan pelayaran, serta **Bar Tur Demo 4 Langkah** untuk presentasi.
   - **Sistem Desain Konsol Maritim (OKLCH Dark Slate):** tangga elevasi 5 tingkat (`sunken < page < surface < raised < hover`), `tabular-nums slashed-zero`, `KpiSkeleton`/`TableSkeleton`, mobile header 2-baris (terverifikasi Playwright `9/9 PASS`, `0` error, skor audit visual `9,0/10`).

---

## 5. Status Kesiapan Sidang Tugas Akhir (Terverifikasi 12 Desember 2026)

- [x] **Konversi Template Buku TA FIF 2025:** Margin 4-3-3-3, Times New Roman 12 pt, spasi 1,5, penomoran halaman awal Romawi bawah & isi Arab kanan atas (awal bab tengah bawah), Daftar Pustaka `IEEEtran`, Cover resmi, Lembar Pengesahan (+ Kaprodi baru), Lembar Orisinalitas Anti-GenAI, Kata Pengantar, Ucapan Terima Kasih, dan Daftar Singkatan/Glosarium.
- [x] **Abstrak & Abstract Patuh Batas FIF:** Abstrak ID 182 kata (6 kata kunci), Abstract EN 168 kata (6 keywords), font 11 pt, tanpa sitasi & tanpa kata "akan".
- [x] **Bab 1–5 Sinkron Delta PB1 & Eksperimen A/B:** Tabel Keterkaitan Tujuan–Pengujian–Kesimpulan, Jadwal 6 Bulan, landasan ISO 668:2020, Manual FIFO berbasis `ts_stack`/`ts_vessel_atb`, konstrain homogenitas ISO 668 (`0/0/0`), 3 profil kapasitas (`5.592/1.004/13.344 TEU`), 5 preset 50–3.477 kontainer, EWS 3 tingkat + antrean `QUEUED`, dan verifikasi visual 60 halaman (`0` error, `0` overfull hbox).
- [x] **Tanda Tangan HD 600 DPI Terpasang:** TTD PB1, PB2, dan Mahasiswa hitam pekat `#000000` terpasang pada Lembar Pengesahan & Lembar Orisinalitas (slot Kaprodi tetap kosong untuk TTD resmi).
- [x] **Log Bimbingan 16 Sesi SIPETA & iGracias:** Diperbarui sesuai Panduan TA FIF 2025 (bahasa natural non-teknis, tanpa conference/EDAS/Tesis, selesai 11 Desember 2026 sebelum batas kumpul 15 Desember).
- [x] **PPT Presentasi Sidang TA (HTML Interaktif + PDF 16:9 untuk Sipeta):** Selesai (`Persiapan_Sidang TA/Presentasi_Sidang_TA/Presentasi_Sidang_TA_103012300015_Muhammad_Ragil.html` & `.pdf` — 17 slide [14 inti + 3 Lampiran Q&A], Style C Maritime Control Console, audit visual Playwright 17/17 PASS + seluler PASS, PDF Full HD `1920×1080` `7,49 MB`).
- [ ] **Kesiapan Demo Live & Bank Pertanyaan Penguji (Mock Defense):** Tahap berikutnya setelah PPT.
- [ ] **Arsip Paper IEEE / Conference:** Ditunda sementara (tidak digunakan untuk syarat kelulusan / Sidang TA).
