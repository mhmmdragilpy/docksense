# PLANNING 2 — Rencana Kerja Dua Sesi Berikutnya

Disusun: 30 Oktober 2026. Lanjutan dari `docs/PLANNING.md` (PLANNING 1) dan
`docs/DATASET-RESEARCH.md` §6B.

> **Self-contained.** Dokumen ini memuat kondisi repo, angka acuan, dan kontrak kerja
> supaya sesi baru bisa langsung bekerja tanpa riwayat percakapan.

---

## 0. Konteks & kondisi terakhir (30 Okt 2026)

### 0.1 Yang sudah selesai

| Area | Status | Bukti |
|---|---|---|
| Dataset inti, ETL, model median + kuantil + konformal | ✅ | `services/ml-engine/RESULTS.md` §1–§5 |
| Triage FAST/MEDIUM/SLOW (LightGBM) | ✅ | `artifacts/triage_report.json` |
| K-Prototypes k=3 | ✅ | `artifacts/kproto_report.json` (silhouette 0,2114) |
| EWS okupansi + Confusion Matrix | ✅ | `artifacts/ews_eval.json` (`RESULTS.md` §7) |
| Uji arsitektur sintetis + konteks publik | ✅ | `RESULTS.md` §9, §9A |
| Notebook 00–07 (dataset deep-dive + GPU + ensemble) | ✅ | `services/ml-engine/notebooks/` |
| **Ensemble LGB+MLP (v3)**: konformal + triage + EWS | ✅ dihitung, **belum diputuskan** | `artifacts/experiments/ensemble/`, `RESULTS.md` §9D |

### 0.2 Angka acuan (jangan diubah tanpa bukti baru)

| Model | MAE test | ρ | ±24 jam | Catatan |
|---|---|---|---|---|
| LightGBM quantile q50 (produksi) | 25,05 h | 0,608 | 66,1 % | dipakai API (`quantile_pre_arrival_strict.joblib`) |
| LightGBM default `train.py` (L1) | 25,48 h | 0,597 | 65,8 % | acuan `metrics.json` |
| Ensemble LGB+MLP q50 | **24,13 h** | **0,625** | **68,0 %** | ΔMAE −3,7 % vs LGB quantile |
| Ensemble: wilcoxon vs LGB | — | — | — | p = 1,6e-19 (signifikan, dari NB 06) |

Konformal ensemble: lebar ±90 = 65,90 j, coverage test 91,5 %.
Triage ensemble: rho label 0,570 (LGB 0,560), rasio SLOW:FAST 3,67 (LGB 3,54),
**label identik 84,3 %** → 15,7 % kontainer berpindah zona.
EWS ensemble: `walk-forward` hanya +0,02…+0,07 F1; moda `global` identik dengan produksi.

### 0.3 Yang belum diputuskan

**Apakah ensemble v3 menggantikan LightGBM di produksi?** Jawabannya baru boleh
"ya" setelah simulasi re-handling menunjukkan reduksi lebih baik **dan** label
yang berpindah tidak merusak operasi. Itu isi Sesi A.

---

## 1. Sesi A — Evaluasi simulasi re-handling ensemble v3

### 1.1 Pertanyaan yang harus dijawab

1. Apakah pergeseran label 15,7 % **menaikkan** reduksi re-handling vs LightGBM?
2. Pada beban berapa (n = 1.000 … 8.000) keunggulan itu muncul/hilang?
3. Apakah keunggulan bertahan pada `head` dan `tail` sampel (bukan hanya satu irisan)?
4. Berapa banyak kontainer `UNASSIGNED` pada tiap strategi (kapasitas tetap constraint)?
5. Bila keunggulan tidak signifikan → **jangan ganti model**. Itu hasil yang sah.

### 1.2 Kondisi awal (periksa dulu, sebelum menulis kode)

```powershell
cd services\ml-engine
.\.venv\Scripts\python.exe -m pytest test_api.py -q          # harus 13 passed
Get-ChildItem artifacts\experiments\ensemble                  # 5 file harus ada
Get-ChildItem artifacts\quantile_ensemble.joblib
```

- `simulate.py` (159 baris) sekarang **hanya** memakai `quantile_pre_arrival_strict.joblib`
  dan `triage.derive_thresholds()` (model LGB). Lihat fungsi `main()`.
- `allocation.py` `YardAllocator` menerima `TriageResult` (label, p25/p50/p75/p90, risk).
- Prediksi test ensemble tersimpan di `artifacts/experiments/ensemble/test_predictions.npz`
  (kunci `lgb_q50`, `ens_q50`, dst.) — **jangan latih ulang MLP** kecuali benar-benar perlu
  (~13 menit, GPU).

### 1.3 Langkah kerja

| # | Tugas | Detail | Kriteria selesai |
|---|---|---|---|
| A1 | Refaktor kecil `simulate.py` | pisahkan `simulate_docksense()` menjadi fungsi yang menerima **vektor kuantil** (p25/p50/p75/p90) + ambang, bukan memanggil model sendiri | fungsi baru bisa dipanggil dari skrip lain tanpa I/O model |
| A2 | Skrip baru `simulate_v3.py` | bandingkan 3 strategi pada sampel yang **sama**: (a) `static_manifest`, (b) `LGB` (produksi), (c) `ENSEMBLE` | output JSON + tabel konsol |
| A3 | Skenario | n ∈ {1.000, 2.000, 3.000, 5.000, 8.000} × irisan {head, tail, acak} × 3 strategi | 15–45 baris hasil; waktu < 10 menit |
| A4 | Metrik | `rehandling_moves`, `per_container`, `unassigned`, reduksi vs static, delta vs LGB | semua tersimpan |
| A5 | Uji stabilitas | ulangi dengan 3 seed sampel acak; laporkan mean ± sd | keputusan tidak bergantung satu sampel |
| A6 | Interpretasi | tulis di `RESULTS.md` §9E + notebook `08_rehandling_ensemble.ipynb` | angka + kesimpulan jujur |

### 1.4 Fakta teknis yang harus dipakai (bukan tebakan)

- `within_period_split()` **acak** per bulan dengan `random_state=42`, jadi test set
  deterministik. `artifacts/experiments/ensemble/test_predictions.npz` berisi prediksi
  ensemble untuk **10.448 kontainer test** dengan urutan = urutan `y_te`
  (hasil `build_matrix(te, PRE_STRICT_SPEC)`), kunci `ens_q25/50/75/90` dan `lgb_q*`.
- `simulate.py` memilih sampel dari `clock_features(load_cases(start=REGIME_END))`
  yang di-merge `exit_ts` (`ts_unstack_to_truck`) dan `stack_ts`, lalu `.tail(N)`.
  Relasi `sample` → `te` = **subset** (semua kontainer test ada di `load_cases`, sama urutannya).
- Karena itu pemetaan prediksi aman: `te["case_id"]` → indeks baris `npz` → kuantil.
  Kontainer di luar test **tidak** punya prediksi ensemble; untuk skenario simulasi
  pakai dua varian dan laporkan keduanya:
  (i) **subset-test saja** (semua kontainer punya prediksi ensemble, paling bersih),
  (ii) **sampel penuh** (kontainer non-test memakai kuantil LGB → disebut "hybrid").
- `simulate_docksense()` sekarang memanggil `build_matrix` + `art["models"]` sendiri, jadi
  strategi ensemble **wajib** memakai fungsi baru yang menerima matriks kuantil jadi.

Kerangka fungsi minimal:

```python
def simulate_with_quantiles(sample, blocks, quantiles: dict[str, np.ndarray], thresholds) -> dict:
    # quantiles: {"q25": ..., "q50": ..., "q75": ..., "q90": ...} per baris sample (terurut sama)
    triage = classify(q["q25"], q["q50"], q["q75"], q["q90"], thresholds)
    alloc = YardAllocator(blocks)
    ...  # identik dengan simulate_docksense, tanpa memanggil model
```

Aturan: antara dua strategi, `alloc` harus **dibuat ulang** (yard kosong) dan urutan
penempatan identik; hanya kuantil/label yang berbeda.

### 1.5 Definisi "layak menggantikan produksi"

Semua harus terpenuhi:

1. MAE test ensemble < MAE LGB (sudah: 24,13 < 25,05) **dan** ρ tidak turun (0,625 > 0,608).
2. Reduksi re-handling ensemble ≥ reduksi LGB + **2 poin persen** pada ≥ 3 dari 5 beban uji
   (setelah rata-rata 3 seed; bila sd antar-seed > 1,5 poin, wajib laporkan interval).
3. `unassigned` tidak meningkat > 10 % relatif.
4. Konformal tetap terkalibrasi (sudah: 91,5 % vs target 90 %).

Bila gagal salah satu → **tetap LGB**, dokumentasikan sebagai temuan ("ensemble lebih
akurat di prediksi tetapi tidak lebih baik di keputusan penempatan").

### 1.6 Jebakan yang harus dihindari

- **Jangan** menghitung re-handling dari label prediksi; selalu dari `exit_ts` aktual
  (`ts_unstack_to_truck`), seperti `simulate.py`.
- **Jangan** mencampur `static` dan `predictive` dengan sampel berbeda.
- **Jangan** menyentuh `artifacts/simulation_report.json` (milik produksi). Output baru:
  `artifacts/experiments/simulate_v3.json`.
- Kapasitas yard = `DEFAULT_BLOCKS` (13.344 TEU). Pada n = 8.000 memang ada `unassigned`;
  itu temuan, bukan bug.

### 1.7 Deliverable Sesi A

- `services/ml-engine/simulate_v3.py`
- `services/ml-engine/notebooks/08_rehandling_ensemble.ipynb`
- `artifacts/experiments/simulate_v3.json`
- `RESULTS.md` §9E + update §0 status di `docs/DATASET-RESEARCH.md`
- **Keputusan tertulis**: ganti model atau tidak, beserta alasan berbasis angka.

---

## 2. Sesi B — UI/UX operasional (bukan tebakan, tapi alur kerja nyata)

### 2.1 Masalah yang sekarang ada (hasil audit kode, 30 Okt 2026)

| # | Temuan | Bukti di kode |
|---|---|---|
| 1 | **Satu halaman datar 345 baris** (`App.tsx`) — KPI, blok, yard 2D, tabel, info model menumpuk tanpa alur kerja | `apps/web/src/App.tsx` |
| 2 | **Bahasa teknis, bukan bahasa operator**: "Unggah BAPLIE (300)", "Jalankan EWS", "Refresh" | header App.tsx |
| 3 | **Data demo disamarkan sebagai data nyata**: tombol mengunggah 300 kontainer acak tanpa label "SIMULASI" | `generateManifest()` di `lib/api.ts` |
| 4 | **Yard 2D hardcode** `maxBays=40, maxRows=12` untuk semua blok; tidak membaca `maxBays/maxRows` blok dari API | `YardGrid.tsx` baris 24–36 |
| 5 | Kontainer di grid tidak bisa diklik; info hanya lewat tooltip `<title>` (tidak bisa digunakan di touch) | `YardGrid.tsx` |
| 6 | Angka model di UI **basi**: "MAE 31 jam, ρ 0,62, coverage 90,5 %" (seharusnya 25,05 / 0,608 / 90,3 %) | App.tsx baris 313–315 |
| 7 | Tidak ada konfirmasi kontekstual untuk tindakan destruktif/besar (resolve semua, ganti blok) | App.tsx |
| 8 | Tidak ada status "sedang memuat/error" untuk tabel kontainer | `containers` query tanpa `isLoading`/`isError` |
| 9 | Tidak ada unduhan laporan/ekspor (operator butuh bukti kerja shift) | tidak ada |
| 10 | `recharts` terpasang tetapi **tidak dipakai** — tidak ada tren okupansi/alert | `package.json` |

### 2.2 Prinsip desain yang dipakai

Satu layar = satu pekerjaan. Persona utama:

- **Operator yard** (shift 8 jam, layar sentuh besar): butuh "di mana saya taruh kontainer ini,
  dan blok mana yang mau penuh?"
- **Supervisor**: butuh tren okupansi, alert, dan bukti (ekspor).
- **Penguji sidang**: butuh bukti model nyata, bukan angka karangan.

Aturan:

1. **Tidak ada angka palsu di UI.** Angka model dibaca dari `/api/ml/model-info`
   (metrik + konformal), bukan ditulis manual di JSX.
2. **Simulasi diberi label.** Semua tombol demo berlabel `DEMO` dan menyuntikkan penanda
   `source: SIMULASI` yang terlihat di tabel.
3. **Flow sesuai urutan kerja**: Kedatangan/BAPLIE → Rekomendasi slot → Yard → EWS → Laporan.

### 2.3 Struktur baru (rute + komponen)

```
src/
├─ App.tsx                 → shell + router sederhana (tab, bukan react-router)
├─ components/
│  ├─ TopBar.tsx           → identitas, status koneksi (API/ML), jam shift, menu
│  ├─ KpiStrip.tsx         → 4 KPI (okupansi, kedatangan hari ini, FAST/MED/SLOW, alert)
│  ├─ BlockMap.tsx         → peta blok + status + sparkline tren 24 jam
│  ├─ YardCanvas.tsx       → Yard 2D interaktif (klik sel → detail kontainer)
│  ├─ RecommendationTable.tsx → tabel rekomendasi + filter + ekspor CSV
│  ├─ AlertPanel.tsx       → daftar alert + acknowledge + riwayat
│  ├─ IngestDialog.tsx     → dialog unggah BAPLIE (file/manifest) + label DEMO
│  └─ ModelCard.tsx        → metrik dibaca dari API (MAE, ρ, coverage, kuantil)
└─ pages/
   ├─ Dashboard.tsx        → ringkasan shift
   ├─ Yard.tsx             → peta blok + Yard 2D + alokasi
   ├─ Alerts.tsx           → EWS
   └─ Reports.tsx          → ekspor & riwayat
```

### 2.4 Tugas Sesi B

| # | Tugas | Detail | Kriteria selesai |
|---|---|---|---|
| B1 | Bersihkan angka basi | `ModelCard` baca `/api/ml/model-info` (`metrics`, `conformal`, `kproto`) | tidak ada angka hardcode di JSX |
| B2 | Rute/tab sederhana | 4 tab tanpa menambah dependency router | URL hash (`#/yard`) → tab aktif |
| B3 | Label DEMO | badge pada data hasil `generateManifest`; simpan `origin` di tabel | DOM menunjukkan `DEMO` |
| B4 | Yard 2D interaktif | klik sel → panel detail (container, klaster, q25–q90, blok alternatif) | keyboard & touch bisa |
| B5 | Yard 2D akurat | `maxBays/maxRows/maxTiers` dari `/api/yard/blocks` (tambahkan field di API) | tinggi tumpukan benar per blok |
| B6 | Tren okupansi | `recharts` sparkline 24 jam dari data blok (tambahkan endpoint ringan atau cache di klien) | grafik tampil < 1 s |
| B7 | Aksi aman | konfirmasi untuk resolve semua alert & ganti blok massal | modal konfirmasi muncul |
| B8 | Ekspor | tombol CSV: kontainer + rekomendasi, alert, ringkasan shift | file terunduh, berisi header |
| B9 | Aksesibilitas | fokus terlihat, kontras ≥ 4,5:1, `aria-label` pada tombol ikon, tabel header `scope` | uji keyboard penuh |
| B10 | Uji UI nyata | Playwright (sudah terpasang di venv, chromium 156) — ambil screenshot tiap halaman | screenshot + tanpa error konsol |

### 2.5 Kontrak data yang perlu ditambah ke API

Tambahkan **minimal** (tanpa mengubah perilaku lama):

| Endpoint | Perubahan |
|---|---|
| `GET /api/yard/blocks` | sertakan `maxBays`, `maxRows`, `maxTiers` (sudah tersedia di tabel `yard_blocks`) |
| `GET /api/containers` | tambahkan `origin` (`BAPLIE`/`SIMULASI`) — boleh dari prefix `id` bila tidak ingin migrasi |
| `GET /api/ml/model-info` (proksi server) | teruskan `metrics`, `conformal`, `kproto` ke web |

Catatan: `/api/ml/model-info` **sudah ada** (`apps/server/src/modules/ml/routes.ts` baris 61)
dan mengembalikan metrik 3 varian + konformal + kproto — cukup; web hanya belum memakainya.
`/api/yard/blocks` diproduksi `evaluateAllBlocks()` (`alerts/engine.ts`) yang **tidak**
mengembalikan `maxBays/maxRows/maxTiers`; perlu ditambahkan di sana (data sudah ada di tabel
`yard_blocks`).

Catatan: **jangan** menambahkan kolom baru ke SQLite tanpa migrasi yang diuji; jalur
terminimal: derive `origin` dari `id` (`MNF-*` = simulasi) — didokumentasikan di README.

### 2.6 Skenario pengujian (dipakai sebagai "user experience playbook")

| Langkah | Harapan |
|---|---|
| 1. Buka dashboard | status API/ML jelas; KPI terisi; tidak ada spinner abadi |
| 2. Unggah manifest **DEMO** 50 kontainer | progress terlihat; badge DEMO; tabel diperbarui |
| 3. Buka tab Yard | peta blok → pilih blok → sel bisa diklik → detail tampil |
| 4. Cari kontainer SLOW | filter SLOW → jumlah sesuai KPI; slot dekat blok penyangga |
| 5. Jalankan EWS | alert muncul dengan konfirmasi; tidak spam (dedupe) |
| 6. Resolve alert | butuh konfirmasi; auto-resolve saat normal |
| 7. Ekspor laporan | CSV terunduh, isi sesuai tabel |
| 8. Matikan ML engine → refresh | UI menandai ML offline, tidak crash, prediksi lama tetap tampil |

### 2.7 Deliverable Sesi B

- Komponen & halaman baru di `apps/web/src` (target: App.tsx < 80 baris sebagai shell).
- `apps/web/src/lib/api.ts` diperluas (model-info, blocks lengkap, ekspor).
- Penyesuaian kecil `apps/server` (field `maxBays/maxRows/maxTiers`).
- `docs/UI-GUIDELINES.md` (aturan desain singkat) + `screenshots/` dari Playwright.
- `apps/web/README` bagian "alur kerja operator" (8 langkah di §2.6).

---

## 3. Urutan pengerjaan & dependensi

```
Sesi A (model)  ──► keputusan ganti model?
                         │
                         ├─ ya  → Sesi B menampilkan metrik ensemble (ModelCard dari API)
                         └─ tidak → Sesi B memakai metrik LGB (tetap dari API)
```

Sesi B **tidak menunggu** Sesi A: UI harus membaca metrik dari API, apa pun model aktif.
Bila Sesi A memutuskan ganti model, yang berubah hanya artefak yang dimuat `main.py`
(`DEFAULT_VARIANT` / file joblib), bukan UI.

### 3.1 Titik masuk cepat per sesi

| Sesi | File pertama dibuka | Perintah verifikasi |
|---|---|---|
| A | `services/ml-engine/simulate.py` (fungsi `simulate_docksense`, `main`) | `python simulate.py` lalu `python simulate_v3.py` |
| B | `apps/web/src/App.tsx`, `apps/web/src/components/YardGrid.tsx`, `apps/server/src/modules/alerts/engine.ts` | `npx vite --port 3000 --host 127.0.0.1` + Playwright |

Service lokal: ML `:8000` (`uvicorn main:app`), API `:4000` (`npx tsx src/app.ts`),
web `:3000` (`npx vite`). Bila web mati: `cd apps/web; npx vite --port 3000 --host 127.0.0.1`.

## 4. Aturan kerja (berlaku untuk kedua sesi)

1. Jangan klaim angka tanpa artefak JSON; setiap eksperimen → `artifacts/experiments/`.
2. Jangan menimpa `metrics.json`, `triage_report.json`, `ews_eval.json`, `simulation_report.json`
   (milik produksi) — tulis file baru dengan suffix.
3. Dataset sintetis & konteks publik **tidak** dipakai training maupun klaim akurasi.
4. Setelah mengubah `main.py`: `pytest test_api.py -q` (13 test) wajib lolos.
5. Setelah mengubah web: `npx tsc --noEmit -p tsconfig.json` + screenshot Playwright.
6. Timeout `train_kproto.py`/`ensemble_v3.py` lama; cache di `artifacts/` boleh dipakai ulang.

## 5. Checklist penutup sesi

### 5.1 Status Sesi B (31 Okt 2026)

| # | Tugas | Status | Bukti |
|---|---|---|---|
| B1 | Bersihkan angka basi | ✅ | `components/ModelCard.tsx` → `/api/ml/model-info`; tampil MAE 25,477 h, ρ 0,5968, cakupan 90,04 % |
| B2 | Rute/tab sederhana | ✅ | `lib/router.ts` (hash `#/yard`), tanpa dependency baru |
| B3 | Label DEMO | ✅ | `origin: SIMULASI` dari prefix `MNF-`, badge di tabel + banner |
| B4 | Yard 2D interaktif | ✅ | `components/YardCanvas.tsx`: klik, Tab→panah→Enter, panel detail |
| B5 | Yard 2D akurat | ✅ | `maxBays/maxRows/maxTiers` dari `/api/yard/blocks` (`alerts/engine.ts`) |
| B6 | Tren okupansi | ✅ | `components/BlockMap.tsx` (recharts) + `lib/hooks.ts` |
| B7 | Aksi aman | ✅ | `ConfirmDialog`: selesaikan semua, demo 300, ganti blok, EWS |
| B8 | Ekspor | ✅ | `downloadCsv` + `pages/Reports.tsx` (3 CSV) |
| B9 | Aksesibilitas | ✅ | `ui_playbook.py` 9a–9c: Tab 14 langkah, kontras ≥ 4,5:1 terukur, tombol ikon bernama |
| B10 | Uji UI nyata | ✅ | `ui_playbook.py`: 30 cek, 0 gagal; `screenshots/01–12` |

Menyusul saat pengerjaan (bukan bagian Sesi B): perbaikan bug ingest saat DB memakai blok
`BLOCK-A..C` — FK gagal karena rekomendasi ML menunjuk blok `I..YY`, dan slot menunjuk blok
berbeda dari blok penempatan. Lihat `apps/server/src/modules/ml/routes.ts`.

### 5.1b Lanjutan prioritas (31 Okt 2026)

| Item | Status | Bukti |
|---|---|---|
| Ganti blok massal | ✅ | `POST /api/containers/reassign` (409 bila kapasitas kurang), halaman Laporan |
| Uji beban ingest 5.000/batch | ✅ | `load_ingest.py`, `artifacts/experiments/load_ingest.json` |
| DB uji terpisah untuk Playbook | ✅ | `make_test_db.py` + `DB_PATH` |
| Prediksi kontainer warisan | ✅ | `refill_predictions.py` (100/100 terisi di DB kerja) |
| Docker Compose terverifikasi | ✅ | 3 container `healthy`, `screenshots/14-docker-dashboard.png`, `15-docker-yard.png` |
| Paginasi + total akurat | ✅ | `GET /api/containers` mengembalikan `total`; KPI pakai total, bukan 500 |

Bug ditemukan & diperbaiki pada putaran ini: `SQLITE_ERROR: too many SQL variables` pada
ingest 5.000 (INSERT/UPDATE dipecah per 200), halaman Yard memilih blok sebelum data siap,
grid kosong saat kontainer tak punya slot, `containers.data` dibaca sebagai array, dan
Dockerfile web/server yang tidak bisa build.

### 5.2 Checklist sesi

- [x] Semua perubahan tercatat di `RESULTS.md` / `docs/` yang relevan.
- [x] Tidak ada proses python/node yatim yang tertinggal (cek `Get-CimInstance Win32_Process`).
- [x] `pytest` 13 passed, `tsc --noEmit` bersih (web + server).
- [x] Daftar screenshot ditulis: `screenshots/01-dashboard`, `02-ingest-demo`,
      `03-yard`, `04-yard-filter-slow`, `05-alerts`, `06-reports`, `07-ml-offline`,
      `08-ingest-progress`, `09-dashboard-filled`, `10-alerts-history`,
      `11-keyboard-focus`, `12-tablet-touch`, `13-reassign`,
      `14-docker-dashboard`, `15-docker-yard`.

