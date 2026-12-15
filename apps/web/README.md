# @docksense/web

Antarmuka operator Dock-Sense (React 19.3 + Vite 8.4 + Tailwind CSS v4 + WebGL 3D Three.js + TanStack Query).

## Menjalankan

```powershell
# dari root repo — butuh API :4000 dan ML engine :8000 hidup
npm run dev:web            # http://127.0.0.1:3000
```

`VITE_API_URL` (default `http://127.0.0.1:4000`) mengarahkan web ke API.

## Alur kerja operator (1 shift = 8 jam)

| # | Langkah | Tab | Yang harus terlihat |
|---|---|---|---|
| 1 | Buka aplikasi | `#/dashboard` | status **ML online/offline** jelas, 4 KPI terisi, tidak ada spinner abadi |
| 2 | Masukkan manifest kedatangan | Dashboard → tombol **Masukkan manifest kedatangan** | berkas JSON (BAPLIE) atau tombol **Demo**; hasil demo diberi badge **SIMULASI** dan tabel langsung diperbarui |
| 3 | Tentukan slot | `#/yard` | peta blok → pilih blok → klik tumpukan (atau fokus grid + panah + Enter) → panel detail: klaster, q25–q90, interval konformal, slot, blok alternatif |
| 4 | Cari kontainer **Lambat** | `#/yard` atau Dashboard | filter Klaster = `Lambat (SLOW)`; jumlah cocok dengan KPI; blok penyangga paling longgar muncul sebagai alternatif |
| 5 | Periksa okupansi (peringatan dini) | `#/alerts` | tombol **Periksa okupansi sekarang** → dialog konfirmasi → ringkasan "x baru, y ditutup otomatis"; kartu pratinjau proyeksi *read-only* H jam ke depan |
| 5b | Analitik ML & simulator 3D | `#/analytics` | komparasi LightGBM vs XGBoost, profil klaster K-Prototypes, simulator live Digital Twin 3D ISO 668, Confusion Matrix EWS, dan benchmarking DES *re-handling* |
| 6 | Tangani peringatan | `#/alerts` | **Selesai** per peringatan, atau **Selesaikan semua** (wajib konfirmasi). Blok yang kembali aman ditutup otomatis oleh job EWS |
| 7 | Serahkan bukti shift | `#/reports` | **Ringkasan shift**, **Kontainer + rekomendasi**, **Riwayat peringatan** — CSV terunduh dengan header (seluruh kontainer, bukan hanya halaman aktif) |
| 7b | Pindahkan kontainer | `#/reports` → *Ganti blok terpilih* | centang kontainer → pilih **Blok tujuan** → **Pindahkan** → konfirmasi; berhasil = kontainer pindah blok dan slot lama dikosongkan |
| 8 | ML mati di tengah shift | semua tab | badge **ML offline**, kartu model menampilkan error + **Coba lagi**, tabel & prediksi lama tetap tampil |

## Kontrak data yang dipakai

| Endpoint | Dipakai untuk |
|---|---|
| `GET /api/yard/blocks` | okupansi + `maxBays/maxRows/maxTiers` → `YardCanvas` |
| `GET /api/containers?block=&cluster=&offset=&limit=` | tabel rekomendasi + kolom `origin` (respons `{total,count,offset,data}`) |
| `POST /api/containers/reassign` | *Laporan → Ganti blok terpilih* (409 bila kapasitas kurang) |
| `GET /api/alerts`, `GET /api/alerts/projection`, `POST /api/alerts/run-ews`, `PATCH /api/alerts/:id/resolve` | halaman Peringatan (reaktif + pratinjau proyeksi read-only) |
| `GET /api/alerts/history?limit=` | riwayat peringatan + CSV |
| `GET /api/ml/health`, `GET /api/ml/model-info`, `GET /api/ml/evaluation`, `POST /api/ml/compare` | status ML, `ModelCard`, Analitik ML, dan Simulator Live 3D |
| `POST /api/containers/batch` | unggah manifest (BAPLIE JSON atau demo) |

### Penanda SIMULASI

Tombol demo memakai id berprefix `MNF-`; server menurunkan `origin: "SIMULASI"` dari prefix itu
(`apps/server/src/modules/ml/routes.ts`). Tidak ada kolom database baru. Semua data BAPLIE asli
bertanda `BAPLIE`. Kolom **Asal data** ada di tabel dan di CSV ekspor.

## Struktur

```
src/App.tsx                 shell + router hash (dashboard | workflow | yard | alerts | analytics | reports)
src/pages/                  Dashboard, Workflow (Simulasi 3D), Yard, Alerts, Analytics, Reports
src/components/             TopBar, KpiStrip, BlockMap, YardCanvas, RecommendationTable, DemoTourBar,
                            CommandDemoModal, OverflowQueueCard, AlertPanel, ProjectionCard, IngestDialog, ModelCard, ui.tsx
src/components/analytics/   ModelComparisonSection, KProtoMappingSection, LiveSimulatorSection,
                            EwsRehandlingSection
src/components/three/       YardBlock3D, BatchCompareYard3D, SimulatorYard3D, ContainerMesh3D,
                            YardSceneShared, isoSpec.ts, textures.ts
src/lib/                    api.ts, hooks.ts, router.ts, types.ts
```

Aturan desain & verifikasi: `docs/UI-GUIDELINES.md`.
Uji UI (8 skenario + aksesibilitas + screenshot): `services/ml-engine/ui_playbook.py`,
smoke test API: `services/ml-engine/ui_api_smoke.py` → hasil di `screenshots/`.
`ui_playbook.py` menulis data demo (`MNF-*`) ke DB lokal.
