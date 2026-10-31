# Dock-Sense — Kajian Dataset Pendukung (Rencana Revisi Proposal)

Disusun: 29 Oktober 2026. Tujuan: mencari data tambahan agar performa model dapat dibuktikan
lebih kuat tanpa melanggar kaidah akademik, sekaligus bahan revisi Proposal TA.

> **Dokumen ini self-contained.** Bagian 0 memuat konteks proyek, angka terkini, dan
> kondisi repo sehingga sesi/agent baru dapat melanjutkan tanpa riwayat percakapan.

---

## 0. Konteks proyek (untuk sesi baru)

### 0.1 Identitas

| Item | Nilai |
|---|---|
| Judul TA | *Pengembangan Aplikasi Peringatan Dini dan Rekomendasi Penataan Peti Kemas Menggunakan XGBoost, LightGBM, dan K-Prototypes* |
| Kode | IF-47-SEAL.01 · NIM 103012300015 · Muhammad Ragil · Universitas Telkom |
| Pembimbing | Eko Darwiyanto, S.T., M.T. · I Gede Manggala Putra, S.Kom., M.Kom. |
| Dokumen | `PROPOSAL_103012300015_MUHAMMAD RAGIL_signed.pdf` (34 halaman) |

### 0.2 Struktur repo

```
docksense/
├─ apps/web            React 19 + Vite + TanStack Query (Yard 2D, KPI, tabel rekomendasi)
├─ apps/server         Fastify 5 + Drizzle + SQLite WAL (EC, klien ML, EWS job)
├─ services/ml-engine  Python 3.12 venv (.venv) — ETL, training, triage, alokasi, FastAPI
│  ├─ data/etl.py              xlsx → parquet
│  ├─ features.py              3 spec fitur + guard anti-leakage
│  ├─ train.py                 LGBM/XGB median + konformal + 5-fold CV
│  ├─ train_quantile.py        q25/50/75/90
│  ├─ train_kproto.py          K-Prototypes (k=3, silhouette 0,2114)
│  ├─ triage.py                FAST/MEDIUM/SLOW
│  ├─ allocation.py            alokasi bay/row/tier
│  ├─ simulate.py              benchmarking re-handling
│  ├─ sensitivity.py           dekomposisi dampak preprocessing
│  ├─ ews_eval.py              Confusion Matrix EWS (proposal §3.6.2)
│  ├─ data/etl_synthetic.py    CSV sintetis CC0 → parquet (arsitektur saja)
│  ├─ check_synthetic.py       isolasi training + kecocokan kontrak skema
│  ├─ probe_public_sources.py  cek akses publik (Pelindo, HUBNET, BPS, HDX, dst)
│  ├─ data/etl_public_context.py  PortWatch + slide Pelindo → indikator konteks
│  ├─ test_live_api.py         uji manual API yang sedang berjalan (:8000)
│  ├─ notebooks/               Jupyter: 00–05 (dataset deep-dive + benchmark GPU)
│  ├─ main.py                  FastAPI (:8000)
│  └─ RESULTS.md               semua angka hasil
├─ DATA/               Dataset of Dwelling Time Process Fix.xlsx
└─ docs/               dokumen ini
```

### 0.3 Cara menjalankan

```powershell
cd services\ml-engine
.\.venv\Scripts\python.exe data\etl.py
.\.venv\Scripts\python.exe train.py --split within
.\.venv\Scripts\python.exe train_quantile.py --variant pre_arrival_strict
.\.venv\Scripts\python.exe train_quantile.py --variant pre_arrival
.\.venv\Scripts\python.exe train_quantile.py --variant post_discharge
.\.venv\Scripts\python.exe train_kproto.py     # k=3, silhouette 0,2114
.\.venv\Scripts\python.exe triage.py
.\.venv\Scripts\python.exe sensitivity.py
```

Service: `uvicorn main:app --port 8000` (ml), `npx tsx src/app.ts` (api :4000),
`npx vite --port 3000` (web). Detail di `README.md`.

### 0.4 Angka terkini (setelah penyelarasan proposal, 29 Okt 2026)

Perubahan yang sudah diterapkan agar konsisten dengan proposal:
target `TRUCK_OUT − DISCHARGE` (§3.2), scope **DRY 20/40ft** (§1.5), **IQR 1,5**
(§3.4), **5-fold CV** (§3.5.3).

| Tahap data | Jumlah |
|---|---|
| Event mentah | 952.069 |
| Kasus valid (dwell > 0, < 60 hari) | 93.567 |
| Setelah scope DRY 20/40ft | 83.422 |
| Setelah IQR (final) | **78.594** |
| Periode latih stabil | 2021-08-01 … 2021-09-30 (52.241 kasus) |

| Varian | RMSE | MAE | ρ | ±24 jam |
|---|---|---|---|---|
| baseline (median) | 47,46 | 34,31 | — | 46,2 % |
| **pre_arrival_strict (LGBM)** | **39,10** | **25,48** | **0,597** | **65,8 %** |
| pre_arrival | 39,71 | 26,05 | 0,583 | 65,1 % |
| post_discharge | 38,72 | 25,54 | 0,606 | 64,9 % |

Quantile (`pre_arrival_strict`): MAE q50 = 25,05 h · ρ 0,608 · recall long-dwell (>96 h) 87,7 %.
Triage: ρ(label vs dwell aktual) = 0,560.

Dekomposisi dampak (`artifacts/sensitivity.json`): IQR **−3,55 h**, perubahan target
**+0,05 h** (netral).

### 0.5 Kondisi yang belum tuntas

| Item | Status | Catatan |
|---|---|---|
| `train_kproto.py` | ✅ selesai (29 Okt 2026) | Run penuh: **k=3**, silhouette 0,2114, klaster 41,0 %/35,7 %/23,3 % (k=2 = 0,3997 ditolak karena hanya polaritas ukuran). Cache `artifacts/cache/` aktif |
| Evaluasi EWS | ✅ tersedia | `ews_eval.py` → `artifacts/ews_eval.json`; hasil & caveat di RESULTS §7 |
| Docs `RESULTS.md` | ✅ diperbarui (revisi 4) | §1–§12 disinkronkan dengan `artifacts/*.json`; MAE 31,01 dihapus |
| Backend/frontend | ✅ diuji ulang | Ingest 1 kontainer: 0 unassigned, 1 slotted, bay/row/tier terisi. Uji batch 300 belum diulang penuh |
| Simulasi re-handling ensemble v3 (Sesi A) | ✅ selesai, **keputusan: tetap LightGBM** | `artifacts/experiments/simulate_v3.json`, `RESULTS.md` §9E, NB 08 |

### 0.6 Fakta dataset yang sudah terverifikasi (jangan diulang risetnya)

- `CUSTOMS_DEL` dan `TRUCK_OUT` = **tanggal booking**, bukan timestamp fisik
  (40 %/62 % negatif) → **tidak boleh** jadi fitur.
- `"TRUCK_IN "` punya trailing space → 22 aktivitas palsu; wajib `.strip()`.
- `GROSS` 18.038 baris dalam kg (bukan ton).
- Rezim bergeser: median dwell Jul 83,8 h → Agu 46,0 h → Sep 38,1 h.
- `case_id` = nomor kontainer + tanggal; kode 4 huruf depan = operator (proxy shipping line).

---

## 1. Kesimpulan utama

Tiga masalah yang membatasi akurasi model saat ini **bukan** algoritma, melainkan
**tiga kolom yang tidak ada di dataset**:

| Fitur yang hilang | Kontribusi terhadap dwell (literatur) | Ada di dataset kita? |
|---|---|---|
| Waktu bersih bea cukai (`customs_cleared_at`) | 40–60 % dari total dwell | ❌ hanya *flag* karantina |
| Identitas haulier / jadwal jemput | 20–40 % | ❌ |
| Konsignee / importir | faktor terbesar setelah bea cukai | ❌ (dianonimkan) |

Selama ketiganya tidak ada, **plafon akurasi realistis** tetap di sekitar
MAE 20–25 jam / ρ 0,60–0,65 — berapa pun algoritma yang dipakai.

Karena itu strategi terbaik: **tambahan data harus dipakai untuk 3 tujuan berbeda**,
bukan dicampur ke satu model:

1. **Data operasional internal** (jika bisa diakses) → menaikkan akurasi
2. **Data pelengkap publik** → memperkuat EWS & kalibrasi waktu
3. **Data sintetis berskema lengkap** → menguji *arsitektur*, bukan mengklaim akurasi

---

## 2. Katalog dataset yang sudah diverifikasi

### A. Dataset inti (sudah dipakai) — tetap sumber utama

| Item | Detail |
|---|---|
| Nama | **Event Log Dwelling Time Dataset** (v1 & v2) |
| Sumber | Mendeley Data, DOI `10.17632/yvp2b4rtp3.1` (v1: 10 Nov 2023) dan `.2` (v2: 26 Jun 2024) |
| Lisensi | **CC BY 4.0** — aman untuk skripsi, wajib sitasi |
| Ukuran | 952.069 event, **95.648 kasus**, 20 aktivitas, 12 atribut |
| Periode | Juli–September 2021 (dikumpulkan 4 & 9 Nov 2021) |
| Paper | Prasetyo, Sarno, Wijaya, Budiraharjo, Sungkono. *Data in Brief*, 2024. PMC11424786 |
| URL | https://data.mendeley.com/datasets/yvp2b4rtp3/2 |

**Yang perlu Anda lakukan:** unduh **v2** bila belum. Paper menyebut 12 atribut
(termasuk `Posision`, `Role`), sedangkan file kerja kita punya 13 kolom — perlu dicek
apakah ada versi dengan `importir ID`, `cost`, atau `waiting time` yang belum terbaca.

**Catatan penting untuk proposal:** paper menulis dataset berasal dari
"*Container Terminal*" **tanpa menyebut Tanjung Priok**. Proposal Anda §1.5 no.3
menjanjikan data Tanjung Priok. Ini **harus diperjelas** di revisi: ganti kalimat jadi
"data sekunder dari repositori publik (CC BY 4.0) yang mewakili pola TOS terminal peti kemas",
atau tetap mengejar data Pelindo sebagai data primer.

---

### B. Dataset sintetis berskema lengkap — untuk validasi arsitektur & EWS

| Item | Detail |
|---|---|
| Nama | **Port container dwell time log** |
| Sumber | databasesample.com, terbit 17 Okt 2026 |
| Lisensi | **CC0 1.0** (public domain) |
| Skala | **527 baris saja** — 10 kapal, 10 blok, 8 haulier |
| URL halaman | https://databasesample.com/datasets/port-container-dwell-time-log |
| URL CSV | `https://database-sample-website.s3.eu-north-1.amazonaws.com/datasets/port-container-dwell-time-log/v1/csv/containers.csv` (+ `vessel_calls.csv`, `yard_blocks.csv`, `hauliers.csv`) |

**Skemanya justru yang kita butuhkan:**

| Kolom | Padanan di dataset kita |
|---|---|
| `vessel_call_id`, `vessel_name`, `service`, `teu_capacity`, `berthed_at` | ❌ tidak ada (hanya case_id embed tanggal) |
| `cargo_class` | sebagian (`CTR_TYPE`) |
| `yard_block_id`, `zone`, `tiers_high` | sebagian (`YARD_BLOCK`, `YARD_SLOT`) |
| **`customs_status`, `customs_cleared_at`** | ❌ hanya `HAS_QUARANTINE_FLAG` |
| **`haulier_id`, `fleet_type`** | ❌ |
| `status` = `in yard` (9 %) | ❌ → **data tersensor untuk survival analysis** |
| `gate_out_at` nullable | ❌ |

**Kegunaan yang sah:** menguji bahwa **arsitektur & query** Dock-Sense menerima skema
lengkap (join 4 tabel, censoring, per-haulier). **Tidak sah** untuk mengklaim akurasi
(499 baris, sintetis penuh — situsnya sendiri menyatakan "not a benchmark").

---

### C. Dataset publik Indonesia — untuk konteks & pembanding

| Item | Isi | Kegunaan |
|---|---|---|
| **BPS — Indikator Rata-rata Dwelling Time** (ID Indah #101690) | Definisi resmi: *"dari tanggal stacking sampai gateout"* — **sama dengan target kita** | ⭐ Sitasi metodologi: bukti target dwell yang dipilih selaras definisi nasional |
| URL | https://sirusa.web.bps.go.id/metadata/indikator/048f5d10-8496-1f7b-f3f0-75d9e6cdb4a9 | |
| **HUBNET Kemenhub** — Arus Bongkar Muat Pelindo I–IV | Arus barang tahunan per pelabuhan 2015–2024 | Skala/volume per terminal untuk justifikasi kapasitas yard |
| URL | https://hubnet.kemenhub.go.id/dataset/content/dataset/61 | |
| **Indonesia Daily Port Activity** (HDX/PortWatch) | Port calls, estimasi volume harian 2019–2026 | Fitur makro: musiman, gangguan rantai pasok |
| URL | https://data.humdata.org/dataset/indonesia-daily-port-activity-data-and-shipment-estimates | |
| **MARITIMHUB Kemenhub** | Master pelabuhan + katalog API | Referensi kode pelabuhan |
| URL | https://maritimhub.kemenhub.go.id | |

**Catatan penting dari BPS:** definisi nasional dwell = **stacking → gate-out**, yaitu
`TRUCK_OUT − STACK`. Ini **bertentangan** dengan ayat proposal §3.2 yang menulis
`DISCHARGE → TRUCK OUT`. Perlu diputuskan dan diselaraskan — lihat §5.

---

### D. Dataset publik internasional — pembanding level *vessel* / agregat

| Item | Isi | Catatan |
|---|---|---|
| **BTS Port Performance — US Container Vessel Dwell Times** | Rata-rata dwell kapal bulanan di 25 pelabuhan AS, 2019–2023 (dari AIS) | ✅ Gratis, resmi pemerintah AS. **Level kapal**, bukan kontainer — hanya untuk pembanding |
| URL | https://www.bts.gov/content/average-us-container-vessel-dwell-times | |
| **SeaVantage** | Dwell kapal per carrier, 10 pelabuhan besar, bulanan | ⚠️ Blog gratis, dataset penuh berbayar |
| **Kpler / MarineTraffic** | AIS & port call | ❌ Komersial |

---

### E. Akses data Pelindo & hasil uji akses publik (29 Okt 2026)

Keputusan pengguna: **tidak memakai surat permohonan**; hanya mengusahakan yang
**benar-benar publik** (tanpa login/NDA). Hasil probe endpoint (`probe_public_sources.py`
→ `artifacts/public_sources_probe.json`) + unduhan nyata:

| # | Sumber | Hasil uji akses | Status |
|---|---|---|---|
| 1 | **Pelindo — Laporan Kinerja Operasional** https://pelindo.co.id/index.php/page/Operasional | **Terbuka** tanpa login: grafik PDF/Google Drive + **gambar JPG** per bulan (Jun 2024–Agu 2026). Sudah diunduh 6 gambar ke `data/public/pelindo_ops_*.jpg` dan angka *Total Container* dibaca manual → `data/public/context_indicators.json` | ✅ **TERAMBIL** (bulanan, agregat perusahaan: TEU, bongkar/muat, YOR, alat) |
| 2 | **Pelindo — Webaccess TPKS / customer portal** https://ibstpks.pelindo.co.id/webaccess/ | Halaman login + *Container Tracking* (input nomor kontainer). Detail vessel & container butuh akun pelanggan | ⛔ publik hanya jadwal kapal; data per kontainer = **milik pelanggan** |
| 3 | **Pelindo — e-PPID** https://ppid.pelindo.co.id + subholding (contoh https://pelindomultiterminal.co.id/ppid/informasi-berkala) | Terbuka: daftar Informasi Berkala/Setiap Saat (laporan tahunan, keuangan, LHKPN). Pemohonan informasi butuh formulir + KTP | ⚠️ publik = **dokumen korporat**, bukan TOS |
| 4 | **HUBNET Kemenhub — Arus Bongkar Muat Pelindo I–IV** https://hubnet.kemenhub.go.id/dataset/content/dataset/61 | Halaman + skema variabel terbuka, **tetapi tombol JSON/EXCEL memanggil `showModalLogin()`** → wajib akun (tombol "formulir permintaan data" untuk non-akun) | ⛔ **unduhan butuh login** |
| 5 | **SIRUSA BPS — Indikator Dwelling Time (#101690)** https://sirusa.web.bps.go.id/metadata/indikator/048f5d10-8496-1f7b-f3f0-75d9e6cdb4a9 | Metadata terbuka (definisi `stacking → gateout`); endpoint API `/api/metadata/...` 404 | ⚠️ **metadata saja**, tidak ada file angka |
| 6 | **PortWatch (HDX) — Indonesia Daily Port Activity** | API CKAN + **CSV 34 MB langsungunduh** (2019-01-01 … 2026-10-23, 97 pelabuhan) | ✅ **TERAMBIL** → `data/public/portwatch_indonesia.csv` |
| 7 | **MARITIMHUB Kemenhub**, **Inaportnet** | Terbuka, tetapi Inaportnet = **login**; Maritimhub = katalog/kode pelabuhan | ⚠️ referensi saja |
| 8 | **BTS / data.transportation.gov — US container vessel dwell** | Export CSV tersedia, tetapi sertifikat SSL gagal diverifikasi dari Python (bukan pemblokiran); dapat diunduh manual via browser | ⚠️ manual |
| 9 | **Katalog Satu Data Indonesia** (CKAN `katalog.data.go.id`) | DNS tidak tersedia dari mesin ini | ❌ belum bisa diuji |
| 10 | **Mendeley — dataset inti** | Terbuka (lihat §2A) | ✅ sudah dipakai |

**Kesimpulan jujur:** data **TOS per kontainer milik Pelindo tidak tersedia publik**
(bukan karena paywall, tapi karena memang data pelanggan & wajib login). Yang benar-benar
bisa diunduh setiap bulan: **agregat kinerja Pelindo** (slide gambar) dan **aktivitas
harian Tanjung Priok** (PortWatch). Keduanya **tidak** punya kolom gate-in/out, pabean,
atau haulier → **tidak bisa** dipakai menembus plafon MAE; hanya untuk konteks skala &
bab diskusi.

**Yang benar-benar tersedia sekarang (`services/ml-engine/data/public/`):**

| File | Isi | Dipakai untuk |
|---|---|---|
| `portwatch_indonesia.csv` | 276.741 baris harian; Tanjung Priok 2.853 baris (2019-01 … 2026-10) | konteks: port calls & volume container per bulan |
| `tanjung_priok_portcalls_monthly.csv` | agregat 94 bulan Tanjung Priok | cek konsistensi volume dengan dataset inti; bab pendahuluan |
| `context_indicators.json` | ringkasan PortWatch + Total Container Pelindo 2024–2025 | justifikasi skala yard & tren |
| `pelindo_ops_2025-10.jpg` … `2026-08.jpg` | slide "Performance Update Ops" (publik) | sumber angka, wajib dicek ulang saat dikutip |

Indikator kunci yang sudah terverifikasi: **Jan–Sep 2021 Tanjung Priok = 2.970 port
call kapal container**, impor container **8,61 juta ton**, ekspor **4,65 juta ton**;
**Pelindo seluruh terminal ≈ 1,13–1,18 juta TEU/bulan (2024–2025)**.

---

## 3. Rekomendasi pemakaian (jangan dicampur sembarangan)

```
┌──────────────────────────────────────────────────────────────────┐
│ A. Dataset inti 952k event  → training model utama (klaim metrik) │
├──────────────────────────────────────────────────────────────────┤
│ B. Skema sintetis 527 baris → uji arsitektur, EWS, censoring      │
│                               (JANGAN klaim akurasi)              │
├──────────────────────────────────────────────────────────────────┤
│ C. BPS + HUBNET + HDX       → konteks, justifikasi target & skala │
│                               (bab pendahuluan & batasan)         │
├──────────────────────────────────────────────────────────────────┤
│ D. BTS vessel dwell         → pembanding tingkat makro            │
│                               (bab diskusi)                       │
├──────────────────────────────────────────────────────────────────┤
│ E. Data Pelindo (usaha)     → bila berhasil: klaim utama TA       │
└──────────────────────────────────────────────────────────────────┘
```

Aturan: **hanya dataset A (dan E bila diperoleh) yang boleh menghasilkan angka MAE/ρ
yang diklaim sebagai hasil penelitian.**

---

## 4. Rencana evaluasi EWS (menutup gap proposal §3.6.2)

Proposal menjanjikan Confusion Matrix untuk EWS tetapi belum ada implementasinya.
Dengan dataset A saja ini sudah bisa dikerjakan:

1. Bentuk deret okupansi yard per jam dari `STACK` (masuk) dan `TRUCK_OUT` (keluar).
2. Label ground truth: blok "akan CRITICAL dalam H jam" (H = 6, 12, 24).
3. Model prediksi: agregasi prediksi dwell per kontainer → proyeksi okupansi.
4. Hitung TP/FP/FN → Precision, Recall, F1, pada ambang 75 % dan 85 %.
5. Laporkan **lead time efektif** (berapa jam lebih awal peringatan muncul).

Hasil ini menjawab **rumusan masalah #1** proposal yang saat ini belum terjawab penuh.

---

## 5. Isu yang harus diselaraskan di revisi proposal

| # | Isu | Kondisi proposal | Kondisi data | Rekomendasi |
|---|---|---|---|---|
| 1 | Definisi dwell | §3.2: `DISCHARGE → TRUCK_OUT` | BPS: `STACK → GATE-OUT`. Selisih median ±1,2 jam | Pakai **`STACK → TRUCK_OUT`** (selaras BPS) dan sebutkan Definisi BPS sebagai rujukan |
| 2 | Sumber data | §1.5: "Tanjung Priok" | Mendeley (anonim, tanpa nama terminal) | Tulis "dataset publik CC BY 4.0 representatif TOS", Tanjung Priok sebagai target fase lanjut |
| 3 | Algoritma | XGBoost, LightGBM, K-Prototypes | Ditambah **quantile regression** (sudah dipakai) | Tambahkan ke §3.5 — ini yang menghasilkan EWS & triage |
| 4 | Evaluasi | RMSE, MAE, MAPE, Confusion Matrix, Silhouette | MAPE tidak stabil (median 54 h, ekor panjang → MAPE 100 %+) | Ganti MAPE dengan **WAPE / coverage interval konformal**; jelaskan alasannya |
| 5 | Outlier | IQR 1.5 | Sudah diterapkan → membuang 4.827 kasus (5,8 %) | Tetap, dan tambahkan tabel sensitivitas (sudah dibuat: `sensitivity.json`) |
| 6 | Batasan | Exclude reefer & DG | Scope DRY 20/40ft sudah diterapkan | Konsisten ✅ |
| 7 | Censoring | Tidak dibahas | 9 % kontainer dataset sintetis masih "in yard" | Tambahkan **survival analysis** sebagai analisis tambahan/nilai kebaruan |

---

## 6. Langkah berikutnya (urut prioritas)

### 6.1 Blocker teknis (selesaikan dulu sebelum riset dataset)

| # | Tugas | Perintah / lokasi | Kriteria selesai |
|---|---|---|---|
| 0a | Selesaikan K-Prototypes | `.\.venv\Scripts\python.exe train_kproto.py` | `artifacts/kproto.pkl` ter-generate, k=3, semua klaster ≥ 15 %, silhouette tercatat |
| 0b | Update `RESULTS.md` | tulis ulang §3–§5 dengan angka di 0.4 | angka lama (MAE 31,01) tidak tersisa |
| 0c | Verifikasi ulang service | jalankan 3 service, uji ingest 300 kontainer | 0 unassigned, Yard 2D terisi, tanpa error konsol |

### 6.2 Tugas dataset

| # | Tugas | Detail |
|---|---|---|
| 1 | Unduh & cek **Mendeley v2** | https://data.mendeley.com/datasets/yvp2b4rtp3/2 — bandingkan kolom dengan `DATA/*.xlsx`; cari `Posision`/`Role`/atribut ke-12 |
| 2 | Unduh **skema sintetis (4 CSV)** | `containers.csv`, `vessel_calls.csv`, `yard_blocks.csv`, `hauliers.csv` dari URL di §2B → `data/etl_synthetic.py` (sudah dibuat; join 4 tabel + 10,0 % `in yard` untuk survival). Verifikasi ulang dengan `--refresh` bila ingin membandingkan checksum muda || 3 | Bangun **evaluasi EWS** | modul baru `services/ml-engine/ews_eval.py` sesuai §4; output `artifacts/ews_eval.json` |
| 4 | Ajukan **permohonan data Pelindo** | ❌ tidak dilakukan (keputusan pengguna). Alternatif publik: `probe_public_sources.py` + `data/etl_public_context.py` (§2E) |
| 5 | Revisi proposal | §3.2 (definisi dwell), §3.5 (quantile), §3.6 (WAPE + coverage), §1.5 (sumber data) |

### 6.3 Aturan kerja untuk sesi berikutnya

1. **Jangan** menambah dataset sintetis ke data training. Hanya dataset A (dan E bila
   didapat) yang menghasilkan angka metrik yang diklaim.
2. **Jangan** memakai `CUSTOMS_DEL`, `TRUCK_OUT`, `customs_wait_hours`, atau `gate_wait_hours`
   sebagai fitur — lihat 0.6.
3. Setiap perubahan preprocessing harus disertai entri baru di `sensitivity.json`.
4. Jalankan `pytest test_api.py -q` (11 test) setelah mengubah `main.py`.
5. Timeout `train_kproto.py` bisa lama: cache ada di `artifacts/cache/`, hapus manual bila
   ingin run ulang dari awal.
6. Dataset sintetis (`data/synthetic/`) hanya untuk `check_synthetic.py`; modul training
   **tidak boleh** membaca folder itu.
7. Jangan konversi timestamp dengan `Series.astype("int64")` di pandas 2.3+/3.x
   (hasilnya mikro-detik, bukan nano). Pakai `ews_eval.epoch_hour()` atau
   `to_numpy(dtype="datetime64[h]")`.
8. Notebook dilarang menulis ke `artifacts/metrics.json`; hasil eksperimen masuk
   `artifacts/experiments/<nama>.json` (lihat `notebooks/README.md`).

---

## 6A. Status eksekusi §6 (29 Okt 2026)

**Sebelum training model** (permintaan pengguna): semua dataset dipelajari dulu lewat
Jupyter lokal + GPU. Hasil ada di `services/ml-engine/notebooks/` (00–05) dan ringkasannya
di §6B.

| # | Tugas | Status | Bukti |
|---|---|---|---|
| 0a | K-Prototypes tuntas | ✅ run penuh | **k=3**, silhouette **0,2114**, klaster 41,0 %/35,7 %/23,3 % → `artifacts/kproto_report.json`, `kproto.pkl`. Silhouette k=2 tertinggi (0,3997) tetapi hanya memisahkan 20ft vs 40ft; k=3 dipilih untuk zonasi (RESULTS §6) |
| 0b | `RESULTS.md` diperbarui | ✅ | revisi 4: angka 0.4 (MAE 25,48) menggantikan MAE 31,01; §12 mencatat uji ulang ingest |
| 0c | Verifikasi service | ✅ (29 Okt 2026) | ML :8000, API :4000, web :3000 hidup; `POST /api/containers/batch` 1 kontainer → `unassigned` 0, `slotted` 1, bay/row/tier terisi, tampil di `/api/yard/slots`; `test_api.py` 11 test lolos |
| 1 | Mendeley v2 vs file lokal | ✅ | File lokal identik v2 (nama & ukuran pokok sama dengan API Mendeley); 12 atribut sesuai paper; tidak ada kolom tambahan (lihat RESULTS §1 butir 6) |
| 2 | Skema sintetis 4 CSV | ✅ | `data/etl_synthetic.py` → 499 baris join penuh, 10,0 % `in yard`; `check_synthetic.py` → isolasi training OK, 7/12 kontrak server terpetakan, gap skema tercatat (`artifacts/synthetic_schema_check.json`) |
| 3 | Evaluasi EWS | ✅ | `ews_eval.py` → `artifacts/ews_eval.json`: CM 75 %/85 % × H 6/12/24, lead time, baseline server-now & oracle. **Temuan:** proyeksi survival belum mengalahkan deteksi reaktif pada data publik (RESULTS §7) |
| 4 | **Akses publik Pelindo** | ⚠️ agregat terbuka; TOS terkunci | lihat §2E: slide kinerja bulanan (termasuk Total Container TEU) **berhasil diunduh**; TOS per kontainer di portal pelanggan = login; HUBNET JSON/EXCEL = login; SIRUSA BPS = metadata saja; arsip `docs/surat-pelindo.md` **dihapus** atas permintaan pengguna. **Tidak ada jalur publik** ke data gate-in/out/pabean/haulier |
| 5 | Revisi proposal | ⬜ perlu penulis | rekomendasi isi ada di §5 dokumen ini + RESULTS §3/§5–§7 |
| 6 | Konteks publik (PortWatch + slide Pelindo) | ✅ diunduh 29 Okt 2026 | `data/public/` + `data/etl_public_context.py` → `context_indicators.json`; **tidak** dipakai training |
| 0c' | Test regresi K-Prototypes | ✅ | `test_api.py` 13 test lolos (2 baru: konsistensi `/model-info` vs report, report vs `k_search`); ML engine di-restart setelah retrain |

**Temuan baru yang harus masuk proposal (2026-10-29):**

- Event `STACK` di dataset tidak membawa `YARD_BLOCK`/`YARD_SLOT` (atribut hanya di
  baris `DISCHARGE`/`VESSEL_ATB`/`BAPLIE`) → occupancy & EWS harus mengambil blok dari
  baris ber-atribut. Sudah diterapkan di `ews_eval.py`.
- Dataset inti **tidak punya kasus aktif/censored** setelah filter dwell > 0; survival
  hanya bisa dipakai sebagai estimator P(tetap), bukan pengganti data tersensor.
  Dataset sintetis punya 10 % kasus `in yard` → hanya untuk desain, bukan akurasi.
- EWS reaktif (server saat ini) memadai untuk deteksi; klaim lead time proaktif
  membutuhkan jadwal kapal/BAPLIE per kontainer → data itu tidak tersedia publik
  (uji akses §2E). Konsekuensi: klaim *lead time proaktif* tidak bisa dibuat dengan
  dataset publik; EWS dilaporkan sebagai deteksi reaktif + batas atas proyeksi.

---

## 7. Rujukan yang sudah terverifikasi

- Prasetyo, H.N., Sarno, R., Wijaya, D.R., Budiraharjo, R., Sungkono, K.R. (2024).
  *Data of dwelling time process at container terminal: Multi-perspective based dataset.*
  Data in Brief. PMC11424786. — DOI dataset: 10.17632/yvp2b4rtp3
- Badan Pusat Statistik. *Indikator: Rata-rata Dwelling Time* (ID Indah 101690). SIRUSA.
- Kementerian Perhubungan. *Arus Bongkar Muat Barang Pelindo I–IV*. HUBNET (unduhan
  butuh login; halaman & skema variabel publik).
- PT Pelabuhan Indonesia. *Laporan Kinerja Operasional* (publik, gambar per bulan).
  https://pelindo.co.id/index.php/page/Operasional
- UN Global Platform / IMF PortWatch. *Indonesia: Daily Port Activity Data*, 2019–2026. HDX.
- U.S. Bureau of Transportation Statistics. *Average U.S. Container Vessel Dwell Times*.
  Port Performance Freight Statistics Program.
- database-sample. *Port container dwell time log* (V1, CC0 1.0, 2026).
- Y-Prasetyo et al. (2025). *Applying Entropy Analysis to Optimize Cargo Dwelling Time
  at Container Terminals.* ACDSA 2025 — bukti bahwa dataset ini memang dipakai riset lanjutan.

---

## 6B. Hasil studi dataset (Jupyter, 29 Okt 2026)

Lingkungan: `.venv` + Jupyter Lab, kernel `docksense-ml` (Python 3.12), **torch 2.14.1+cu130**,
GPU **RTX 2050 4 GB (sm_86, 16 SM)**. Semua notebook sudah dieksekusi tanpa error
(00 → 05; lihat `services/ml-engine/notebooks/README.md`).

### Temuan per dataset

| Dataset | Temuan utama | Keputusan |
|---|---|---|
| **Inti (Mendeley)** | median 44,8 jam (periode stabil) · skew 1,26 · `mean/median` 1,28 · drift Jul 80,9 → Sep 40,7 jam · red-flag PIB: median **114,2 h** vs **43,0 h** (62 % vs 16 % > 96 h) · blok nyaris tanpa efek univariat (ρ 0,02) | Sumber klaim metrik; fitur pabean = **gap nomor satu** |
| **Sintetis (CC0)** | R² clearance↔dwell 0,30; residual pasca-pabean **uniform** · η² haulier/blok/kargo/status **≤ 0,018** (tidak ada efek) · log-rank pabean p = 0,43 · Cox: hanya ukuran 40 ft signifikan (p = 0,028) | Demo survival & skema; **bukan** evaluasi akurasi |
| **PortWatch** | 276.741 baris harian, 97 pelabuhan, 2019-01 … 2026-10-23 · Priok 2.853 hari, tanpa hari hilang · Jan–Sep 2021: 2.970 port call container, impor 8,61 juta ton | Konteks volume & tren; bukan fitur |
| **Slide Pelindo** | Total Container ≈ 1,08–1,20 juta TEU/bulan (2024), ≈ 1,18 juta (2025 YTD) — angka dibaca manual | Justifikasi skala; wajib verifikasi visual |

### Temuan GPU (NB 04–05)

| Model | CPU (42 ribu train) | GPU | Kesimpulan |
|---|---|---|---|
| LightGBM | 0,8–8,0 s (400–2000 pohon) | **tidak tersedia** (wheel PyPI tanpa OpenCL) | tetap CPU |
| XGBoost `hist` | 0,8–4,5 s | CUDA **2–3× lebih lambat**; MAE selisih 0,06 h | tetap CPU |
| Torch MLP | w=64 5,1 s · w=256 13,3 s · w=1024 65,4 s | 4,4 s · 4,1 s · 6,3 s | **GPU untuk MLP lebar ≥ 256 (×3,3–×10,4)** |
| GEMM | — | FP32 2,3 · TF32 3,6 · FP16 7,7 TFLOP/s | bukti GPU hidup |

### Hasil eksperimen training GPU (NB 06, 29 Okt 2026)

| Model | MAE | RMSE | ρ | ±24 jam | Lolos aturan ganti model? |
|---|---|---|---|---|---|
| LightGBM L1 (produksi) | 25,48 | 39,10 | 0,597 | 65,8 % | — |
| MLP GPU 3-seed | 25,11 | 38,93 | 0,588 | 66,6 % | ❌ (ρ turun; Wilcoxon p = 0,85) |
| **Ensemble LGB+MLP** | **24,40** | **37,43** | **0,619** | **67,4 %** | ✅ (Wilcoxon p = 1,6e-19) |

Bukti: `notebooks/06_deep_tabular_gpu.ipynb`, `artifacts/experiments/06_deep_tabular_gpu.json`,
ringkasan di `RESULTS.md` §9B.

### Rencana lanjutan

Lihat `docs/PLANNING-2.md`: Sesi A (simulasi re-handling ensemble v3 + keputusan ganti model)
dan Sesi B (UI/UX operasional). Dokumen itu memuat kondisi awal, kontrak kerja, kriteria
selesai, dan jebakan per sesi.

**Sesi A selesai (30 Okt 2026):** simulasi re-handling LGB vs ensemble v3 sudah dijalankan
(`artifacts/experiments/simulate_v3.json`, `RESULTS.md` §9E). Syarat 2 dari 4 gagal →
**keputusan tetap LightGBM.** Sisa pekerjaan = Sesi B (UI/UX).

### Kesimpulan untuk tahap training berikutnya

1. Model final **tetap** LightGBM kuantil + konformal di CPU (klaim skripsi), karena
   (a) GPU tidak mempercepat tree booster pada ukuran data ini, dan (b) hasil sudah tervalidasi.
2. GPU dipakai untuk **eksperimen deep tabular** (MLP/embedding/survival) sebagai pembanding —
   sudah dilakukan (NB 06): MLP sendiri **tidak** layak menggantikan LightGBM; yang layak
   adalah **ensemble LGB+MLP** sebagai kandidat varian v3 (MAE −4,2 %, ρ +0,02).
3. Konformal + triage + EWS ensemble **sudah dihitung** (NB 07, `RESULTS.md` §9D):
   konformal tetap terkalibrasi (cov90 91,5 %, lebar ±65,9 j), triage ensemble sedikit lebih
   baik (ρ 0,570 vs 0,560; SLOW:FAST 3,67 vs 3,54) tetapi 15,7 % label berpindah zona.
   **EWS ensemble belum mengalahkan deteksi reaktif** (walk-forward hanya +0,02…+0,07 F1;
   moda prediksi q90 = batas atas karena hanya kontainer test yang berprediksi).
4. Kandidat perbaikan kecil sebelum training ulang: tambahkan `ts_truck_out` dan
   `dwell_stack_hours` ke `FORBIDDEN_ALWAYS` di `features.py` (saat ini keduanya lolos guard).
5. Data baru yang **layak dibuka** untuk menembus plafon: waktu pabean per kontainer
   (red flag 114 h vs 43 h adalah bukti langsung). Tidak tersedia publik → ditulis sebagai
   batasan, bukan dikarang.
