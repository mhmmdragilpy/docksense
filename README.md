# Dock-Sense — Predictive Port Intelligence Platform

Platform prediksi *container dwell time* dan rekomendasi penempatan peti kemas
(storage yard) untuk mengurangi re-handling. Model dilatih dari data logistik
pelabuhan nyata (952.069 event, 95.648 kontainer).

## Arsitektur

```
 apps/web (React 19 + Vite)  ──HTTP──►  apps/server (Fastify 5)  ──HTTP──►  services/ml-engine (FastAPI)
      Yard 2D, KPI, tabel                 SQLite + Drizzle                       LightGBM quantile
      prediksi & rekomendasi              EWS job, ingest manifest               K-Prototypes + alokasi slot
```

| Komponen | Teknologi |
|---|---|
| Web | React 19, Vite 6, TypeScript, Tailwind 3, TanStack Query, lucide-react |
| API | Fastify 5, Zod, Drizzle ORM, LibSQL/SQLite (WAL) |
| ML | Python 3.12, FastAPI, LightGBM, XGBoost, scikit-learn, kmodes, pandas |

## Hasil model (test 10.448 kontainer, periode 2021-08..09)

| Metrik | Baseline | Dock-Sense |
|---|---|---|
| MAE | 34,31 h | **25,48 h** (LGBM) · 24,40 h (ensemble LGB+MLP, kandidat) |
| Spearman ρ | — | **0,60** · 0,62 (ensemble) |
| Akurasi ±24 jam | 46,2 % | **65,8 %** |
| Recall long-dwell (>96 h) | — | **87,7 %** (q90) |
| Reduksi re-handling (simulasi 3.000 kontainer) | — | **73,2 %** (sensitif 37–73 %) |
| Confusion Matrix EWS | — | lihat `RESULTS.md` §7 (jujur: proyeksi belum mengalahkan deteksi reaktif) |

Detail lengkap: [`services/ml-engine/RESULTS.md`](services/ml-engine/RESULTS.md).

## Menjalankan (lokal, Windows/PowerShell)

### 1. Siapkan dataset + model

```powershell
cd services\ml-engine
uv venv --python 3.12 .venv
uv pip install --python .venv\Scripts\python.exe -r requirements.txt

# pipeline (sekali saja, ~3 menit)
.\.venv\Scripts\python.exe data\etl.py
.\.venv\Scripts\python.exe train.py --split within
.\.venv\Scripts\python.exe train_quantile.py --variant pre_arrival_strict
.\.venv\Scripts\python.exe train_quantile.py --variant pre_arrival
.\.venv\Scripts\python.exe train_quantile.py --variant post_discharge
.\.venv\Scripts\python.exe train_kproto.py
.\.venv\Scripts\python.exe triage.py
```

### 2. Migrasi database

```powershell
cd ..\..
cd apps\server
npx drizzle-kit migrate --config=./drizzle.config.cjs
```

### 3. Jalankan tiga service (terminal terpisah)

```powershell
# 1) ML engine
cd services\ml-engine
.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000

# 2) Core API
cd apps\server
npx tsx src/app.ts

# 3) Web
cd apps\web
npx vite --port 3000 --host 127.0.0.1
```

Buka <http://127.0.0.1:3000>.

## Docker Compose

```bash
docker compose up --build
```

Web `:3000` (nginx), API `:4000`, ML `:8000`. Artifact model wajib sudah dilatih
(langkah 1) sebelum build image ML.

- Skema DB + 10 blok awal dibuat otomatis saat container API mulai (volume `docksense-data` kosong tetap jalan).
- Build `ml-engine` mengunduh paket Python besar; bila gagal karena timeout jaringan, ulangi
  `docker compose build ml-engine` (sudah ada `--retries 5 --timeout 120`).
- Dockerfile web memakai context repo root (lockfile workspace), bukan `apps/web`.
- Diverifikasi 31 Okt 2026: ketiga container `healthy`, dashboard & Yard tampil dari build produksi
  (`screenshots/14-docker-dashboard.png`, `15-docker-yard.png`), tanpa error konsol.

## Endpoint utama

| Method | Path | Keterangan |
|---|---|---|
| GET | `/api/yard/blocks` | okupansi per blok (read-only) + `maxBays/maxRows/maxTiers` |
| GET | `/api/yard/slots` | posisi bay/row/tier untuk Yard 2D |
| GET | `/api/containers?block=&cluster=&offset=&limit=` | daftar kontainer + prediksi; respons `{total,count,offset,data}` |
| POST | `/api/containers/batch` | ingest manifest BAPLIE (idempoten, maks 5.000/batch) |
| POST | `/api/containers/reassign` | pindahkan kontainer `{ids[], blockId}`; tolak 409 bila kapasitas kurang |
| POST | `/api/containers/allocate` | alokasi slot via ML |
| GET | `/api/alerts` | alert EWS aktif |
| GET | `/api/alerts/history?limit=` | riwayat alert (aktif + selesai) |
| PATCH | `/api/alerts/:id/resolve` | tutup alert |
| POST | `/api/alerts/run-ews` | jalankan job EWS manual |
| GET | `/api/ml/health` | status ML engine |
| GET | `/api/ml/model-info` | metrik model + konformal + cakupan + kproto (dipakai `ModelCard`) |

Catatan kontrak:

- `GET /api/yard/blocks` mengirim `maxBays`, `maxRows`, `maxTiers` (Yard 2D memakai dimensi ini, tanpa hardcode).
- `GET /api/containers` menambahkan `origin` (`BAPLIE` / `SIMULASI`), diturunkan dari prefix id: id `MNF-*`
  berarti data demo dari tombol **Demo** di web. Tidak ada kolom database baru.
- `POST /api/containers/batch` hanya menempatkan kontainer ke blok yang ada di tabel `yard_blocks`;
  rekomendasi ML untuk blok lain (mis. `M`) tidak dipakai. Kontainer tanpa slot diberi `bay/row/tier = NULL`.

ML engine langsung: `/predict/dwell-time`, `/predict/batch`, `/allocate`,
`/model-info`, `/recommend/clusters`.

## Pengujian

```powershell
cd services\ml-engine
.\.venv\Scripts\python.exe -m pytest test_api.py -q      # 13 test
.\.venv\Scripts\python.exe ui_api_smoke.py               # kontrak API Sesi B (butuh API + ML hidup)

# UI: API dengan DB uji supaya data kerja tidak tersentuh
.\.venv\Scripts\python.exe make_test_db.py "$env:TEMP\docksense-ui-test.db"
#   di terminal lain, dari apps\server:
#   $env:DB_PATH="$env:TEMP\docksense-ui-test.db"; npx tsx src/app.ts
.\.venv\Scripts\python.exe ui_playbook.py                # 8 skenario UI + aksesibilitas + screenshot
.\.venv\Scripts\python.exe load_ingest.py "$env:TEMP\docksense-ui-test.db"   # uji beban 2 x 5.000

cd apps\server
npx tsc --noEmit                                          # typecheck

cd apps\web
npx tsc --noEmit -p tsconfig.json
```

`ui_playbook.py` **menulis data demo** (`MNF-*`) dan membuat alert nyata di DB lokal;
pakai DB uji bila tidak ingin mengotori data kerja.

### Database lama (sebelum Sesi B)

Bila `docksense.db` berasal dari backup lama (`no such column: dedupe_key`, `resolved_at`,
atau kolom prediksi hilang):

```powershell
.\services\ml-engine\.venv\Scripts\python.exe apps\server\fix_schema.py docksense.db
.\services\ml-engine\.venv\Scripts\python.exe services\ml-engine\refill_predictions.py docksense.db
```

Keduanya idempoten dan hanya menambah kolom/tabel yang ada di `apps/server/drizzle/0000_*.sql`.

## Rencana kerja berikutnya

Kedua sesi di [`docs/PLANNING-2.md`](docs/PLANNING-2.md) **selesai**:

1. **Sesi A — evaluasi simulasi re-handling ensemble v3**: hasil `artifacts/experiments/simulate_v3.json`,
   `RESULTS.md` §9E, notebook 08. **Keputusan: tetap LightGBM** (ensemble lebih akurat di prediksi,
   tidak lebih baik di keputusan penempatan).
2. **Sesi B — UI/UX operasional**: dashboard per alur kerja operator (Kedatangan → Rekomendasi →
   Yard → Peringatan → Laporan), metrik dari `/api/ml/model-info` (tanpa angka hardcode), data demo
   berlabel **SIMULASI**, Yard 2D interaktif dengan dimensi dari API. Aturan desain:
   [`docs/UI-GUIDELINES.md`](docs/UI-GUIDELINES.md); alur operator: [`apps/web/README.md`](apps/web/README.md);
   bukti: [`screenshots/`](screenshots/).

Sisa yang belum dikerjakan:

- Penugasan ulang blok massal — **selesai** (`POST /api/containers/reassign`, halaman Laporan → *Ganti blok terpilih*).
- Uji beban ingest — **selesai**: `services/ml-engine/load_ingest.py`, hasil `artifacts/experiments/load_ingest.json`
  (2 × 5.000 kontainer: 5,0 s lalu 2,4 s; batch kedua `unassigned` penuh karena kapasitas yard habis — temuan, bukan bug).
- Retensi `prediction_log`: belum ada pembersihan otomatis (tumbuh ~1 baris per kontainer per ingest).

## Notebook lokal (Jupyter + GPU CUDA)

```powershell
cd services\ml-engine
.\.venv\Scripts\python.exe -m jupyter lab notebooks
# kernel: "Dock-Sense ML (Python 3.12 + CUDA)"
```

Urutan & konvensi: [`services/ml-engine/notebooks/README.md`](services/ml-engine/notebooks/README.md).
Ringkas: NB 00–03 mengenali dataset (inti, sintetis, PortWatch, Pelindo), NB 04–05
memverifikasi GPU — hasil ukur: tree booster (LGBM/XGB) **tetap CPU** (XGB CUDA 3× lebih
lambat pada 42 ribu baris), MLP Torch **3–10× lebih cepat di GPU** untuk lebar layer ≥ 256.
NB 06 membandingkan MLP GPU vs LightGBM: MLP sendirian tidak signifikan, tetapi
**ensemble LGB+MLP** menurunkan MAE 4,2 % dan menaikkan ρ ke 0,62 (kandidat varian v3).
NB 07 menghitung ulang konformal + triage + EWS untuk ensemble: konformal & triage layak,
**EWS ensemble belum mengalahkan deteksi reaktif** (lihat `RESULTS.md` §9D).

## Konteks publik (bukan training)

`services/ml-engine/data/public/` berisi unduhan publik untuk bab pendahuluan/diskusi:

- `portwatch_indonesia.csv` — aktivitas harian 97 pelabuhan (HDX/IMF PortWatch), termasuk
  Tanjung Priok 2019–2026. Ringkasan: `data/etl_public_context.py`.
- `pelindo_ops_*.jpg` — slide "Laporan Kinerja Operasional" Pelindo (publik, per bulan);
  angka Total Container dibaca manual ke `context_indicators.json`.
- Status akses tiap sumber (Pelindo, HUBNET, BPS, HDX, BTS): `docs/DATASET-RESEARCH.md` §2E
  dan `artifacts/public_sources_probe.json` (jalankan `probe_public_sources.py`).

Data TOS per kontainer Pelindo **tidak** tersedia publik; angka konteks ini tidak boleh
dicampur ke training (`docs/DATASET-RESEARCH.md` §3).

## Catatan metodologi penting

1. **Fitur pre-arrival**: model hanya memakai data yang tersedia saat BAPLIE masuk.
   `CUSTOMS_DEL` dan `TRUCK_OUT` pada dataset sumber adalah *tanggal booking*,
   bukan timestamp fisik (40 %/62 % negatif) — **tidak dipakai sebagai fitur**.
2. **Rezim operasional bergeser** (median dwell 84 h → 38 h selama Jun–Sep 2021),
   sehingga model final dilatih pada 2021-08..09 dengan split dalam-periode.
3. **Label triage ditentukan median**, p90 hanya untuk tingkat risiko.
4. **Kapasitas yard adalah constraint nyata**: pada simulasi 8.000 kontainer,
   sebagian tidak mendapat slot. Prediksi saja tidak menambah kapasitas.

## Struktur

```
apps/web            React 19: shell + 4 tab (Dashboard, Yard, Peringatan, Laporan)
  src/pages/        Dashboard.tsx, Yard.tsx, Alerts.tsx, Reports.tsx
  src/components/   TopBar, KpiStrip, BlockMap, YardCanvas, RecommendationTable,
                    AlertPanel, IngestDialog, ModelCard, ui.tsx
  src/lib/          api.ts, hooks.ts, router.ts, types.ts
apps/server         Fastify API, EWS engine, klien ML, skema Drizzle
services/ml-engine  ETL, training, triage, alokasi, simulasi, FastAPI
  ui_playbook.py    uji UI 8 langkah + aksesibilitas (Playwright) → screenshots/
  ui_api_smoke.py   smoke test kontrak API Sesi B
DATA/               dataset sumber (xlsx)
docs/               PLANNING, DATASET-RESEARCH, UI-GUIDELINES
screenshots/        bukti tampilan tiap kondisi (dihasilkan ui_playbook.py)
```

