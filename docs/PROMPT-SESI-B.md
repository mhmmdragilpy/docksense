# Prompt Sesi B — UI/UX Operasional Dock-Sense

> Salin seluruh isi blok di bawah ini ke sesi baru. Jangan ubah bagian "WAJIB DIBACA"
> dan "SKENARIO UJI" tanpa alasan kuat.

---

```
Kamu melanjutkan proyek TA "Dock-Sense" di
C:\Users\Mang Do-san\Documents\PROJECTS\docksense (Windows, PowerShell, tanpa git).

WAJIB DIBACA DULU (jangan mulai kode sebelum membaca semuanya):
1. docs/PLANNING-2.md → BAGIAN 2 (Sesi B). Ini kontrak kerjamu.
2. apps/web/src/App.tsx (345 baris), apps/web/src/components/YardGrid.tsx,
   apps/web/src/lib/api.ts.
3. apps/server/src/app.ts, src/db/schema.ts, src/modules/alerts/engine.ts,
   src/modules/ml/routes.ts, src/modules/ml/client.ts.
4. services/ml-engine/RESULTS.md §3, §4, §9D (angka model yang harus tampil benar).

TUJUAN
Ubah dashboard satu-halaman menjadi UI yang mengikuti alur kerja operator yard
nyata, dengan angka model dibaca dari API (bukan hardcode), data demo diberi label
DEMO, dan Yard 2D benar-benar bisa dipakai (klik sel, sesuai ukuran blok).

TEMUAN AUDIT YANG HARUS DIPERBAIKI (sudah diverifikasi di kode, bukan tebakan):
1. App.tsx menumpuk KPI + blok + yard 2D + tabel + info model dalam satu halaman.
2. Bahasa teknis ("Unggah BAPLIE (300)", "Jalankan EWS") tidak sesuai bahasa operator.
3. Data demo 300 kontainer acak tidak diberi label SIMULASI/DEMO.
4. YardGrid.tsx hardcode maxBays=40, maxRows=12 untuk semua blok.
5. Kontainer di grid tidak bisa diklik; detail hanya lewat tooltip <title>.
6. Angka model di UI basi: "MAE 31 jam, rho 0,62, coverage 90,5 %"
   → yang benar (dari /api/ml/model-info): MAE LightGBM 25,477 h, RMSE 39,101,
   rho 0,5968, ±24h 65,76 %, konformal 90 % lebar ±61,34 j, coverage 90,04 %.
7. Tidak ada konfirmasi untuk aksi besar (resolve semua alert, ganti blok massal).
8. Tabel kontainer tidak punya state loading/error.
9. Tidak ada ekspor CSV (operator butuh bukti kerja shift).
10. recharts sudah terpasang tetapi tidak dipakai (tidak ada tren okupansi).

YANG HARUS DIKERJAKAN (urutan):
B0. Verifikasi kondisi awal: ML :8000, API :4000, web :3000 hidup.
    cd services\ml-engine; .\.venv\Scripts\python.exe -m pytest test_api.py -q  # 13 passed
    Bila web mati: cd apps\web; npx vite --port 3000 --host 127.0.0.1
B1. ModelCard: baca /api/ml/model-info (metrics varian pre_arrival_strict + conformal
    + kproto). Hapus SEMUA angka hardcode di JSX.
B2. Pisahkan halaman memakai hash URL tanpa menambah dependency router:
    #/dashboard (ringkasan shift), #/yard (peta blok + Yard 2D + alokasi),
    #/alerts (EWS), #/reports (ekspor & riwayat). App.tsx jadi shell < 100 baris.
B3. Label DEMO: data hasil generateManifest ditandai jelas (badge + kolom Asal
    BAPLIE/DEMO). Turunkan dari prefix id "MNF-" tanpa migrasi DB.
B4. Yard 2D interaktif: klik/fokus sel → panel detail (container, klaster, q25–q90,
    risiko, blok, tier). Harus bisa keyboard (Tab + Enter) dan touch.
B5. Yard 2D akurat: kirim maxBays/maxRows/maxTiers dari /api/yard/blocks.
    `db.select().from(yardBlocks)` (baris 23 engine.ts) sudah memuat field itu —
    cukup tambahkan ke objek hasil `BlockOccupancyStatus` (baris ~41) + tipe di web.
B6. Tren okupansi 24 jam memakai recharts (poll /api/yard/blocks, simpan ring buffer
    di klien; tanpa tabel baru di SQLite).
B7. Konfirmasi modal untuk resolve semua alert & aksi massal.
B8. Ekspor CSV: kontainer+rekomendasi, daftar alert, ringkasan shift.
B9. Aksesibilitas: aria-label tombol ikon, <th scope>, fokus terlihat, kontras ≥ 4,5:1,
    status tidak hanya lewat warna (tambahkan teks/ikon).
B10. Uji nyata dengan Playwright (sudah terpasang: .venv services/ml-engine, chromium 156):
     ambil screenshot tiap halaman ke screenshots/, cek console error = 0.

SKENARIO UJI (harus dibuktikan, bukan diasumsikan):
1. Buka dashboard → status API/ML jelas, KPI terisi, tidak ada spinner abadi.
2. Unggah manifest DEMO 50 kontainer → progress terlihat, badge DEMO muncul.
3. Tab Yard → pilih blok → klik sel → detail kontainer tampil.
4. Filter SLOW → jumlah konsisten dengan KPI triage.
5. Jalankan EWS → alert muncul, tidak spam (dedupe), ada konfirmasi.
6. Resolve alert → konfirmasi → hilang dari daftar aktif.
7. Ekspor CSV → file terunduh dengan header benar.
8. Matikan ML engine sementara → UI menandai ML offline, tidak crash.

ATURAN KERJA:
- Jangan mengubah perilaku API lama tanpa alasan; perubahan aditif saja.
- Jangan menambah dependency (router, UI kit, state lib) — sudah ada yang cukup.
- Jangan menulis angka model di JSX; semua dari API.
- TypeScript strict + noUnusedLocals: jalankan npx tsc --noEmit -p apps/web/tsconfig.json.
- Setelah menyentuh apps/server: npx tsc --noEmit (di apps/server) dan pytest tetap 13 passed.
- PowerShell: hindari Tee-Object saat menjalankan python; jalankan langsung.
- Jangan membuka/menutup proses milik pengguna tanpa izin.

KELUARAN YANG DIMINTA:
1. Struktur baru apps/web/src (pages/ + components/) dengan App.tsx sebagai shell.
2. Perubahan aditif apps/server (field maxBays/maxRows/maxTiers).
3. screenshots/ hasil Playwright + catatan console bersih.
4. docs/UI-GUIDELINES.md (aturan singkat: alur, warna status, aksesibilitas, label DEMO).
5. README apps/web: 8 langkah alur kerja operator.
6. Ringkasan akhir: daftar file berubah + bukti uji (tsc bersih, screenshot, 13 test lolos).
```

---

## Catatan pemakaian

| Hal | Detail |
|---|---|
| Estimasi waktu | 2–4 jam |
| Prasyarat | 3 service hidup (ML :8000, API :4000, web :3000) |
| Risiko | Playwright butuh browser terpasang (sudah ada Chromium 156 di venv ml-engine) |
| Jangan lakukan | menambah kolom DB tanpa migrasi teruji; menulis metrik manual di UI |
| Lanjutan setelah sesi | review screenshot dengan pengguna; baru pertimbangkan menampilkan metrik ensemble (bergantung keputusan Sesi A) |
