# UI Guidelines — Dock-Sense Web

Aturan singkat untuk `apps/web`. Wajib diikuti saat menambah halaman/komponen.

## 1. Satu layar = satu pekerjaan

| Tab | Persona | Pekerjaan |
|---|---|---|
| `#/dashboard` | Supervisor / penguji sidang | ringkasan shift: KPI, peringatan, rekomendasi, bukti model |
| `#/yard` | Operator yard | di mana menaruh kontainer ini, blok mana yang mau penuh |
| `#/alerts` | Supervisor | peringatan aktif + riwayat |
| `#/reports` | Supervisor | ekspor bukti kerja shift (CSV) |

Urutan kerja operator: **Kedatangan/BAPLIE → Rekomendasi slot → Yard → Peringatan → Laporan**.

## 2. Tidak ada angka palsu

- Metrik model **hanya** dari `GET /api/ml/model-info` (`useModelInfo`). Dilarang menulis angka di JSX.
- Acuan yang tampil saat ini (dari `artifacts/metrics.json`, varian `pre_arrival_strict`):
  MAE **25,477 h**, ρ **0,5968**, ±24 jam **65,76 %**, konformal 90 % **±61,344 h**,
  cakupan empiris **90,04 %**, K-Prototypes k=**3**, silhouette **0,2114**.
  Angka lama "31 jam / 0,62 / 90,5 %" **basi** — jangan dikembalikan.
- Bila ML mati: tampilkan error + tombol coba lagi, **jangan** crash dan jangan menghapus prediksi tersimpan.

## 3. Simulasi selalu berlabel

- Data dari `generateManifest()` memakai prefix id `MNF-`. Server menurunkan `origin: "SIMULASI"` dari prefix itu (tanpa kolom DB baru).
- Setiap baris simulasi menampilkan badge **SIMULASI**; halaman memberi ringkasan jumlahnya.
- Aksi demo besar (≥ 300 kontainer) wajib lewat `ConfirmDialog`.

## 4. Dimensi yard dari API, bukan hardcode

- `YardCanvas` menerima `maxBays / maxRows / maxTiers` dari `GET /api/yard/blocks`.
- Dilarang hardcode `maxBays=40, maxRows=12` (temuan audit #4). Fallback ke ukuran data hanya bila blok tidak diketahui.
- Tumpukan melebihi `maxTiers` diberi penanda `n/maxTiers`.

## 5. Interaksi

- Sel yard bisa diklik **dan** dioperasikan keyboard: fokus grid → panah → `Enter`/`Spasi`.
- Detail kontainer selalu bisa ditutup (tombol dengan `aria-label`).
- Aksi destruktif/massal (selesaikan semua peringatan, ganti blok) wajib `ConfirmDialog` yang menyebut jumlah/akibat.
- Ganti blok memakai `POST /api/containers/reassign`; server menolak (409) bila kapasitas TEU blok tujuan kurang —
  UI menampilkan pesan galat apa adanya, tanpa menyembunyikan.
- Tabel dengan fetch wajib punya tiga keadaan: memuat, gagal (dengan coba lagi), kosong.

## 6. Gaya & aksesibilitas

- Latar `slate-950`, kartu `slate-900/60` + `border-slate-800`. Teks minimum `text-[11px]`; label penting `slate-300` ke atas (kontras ≥ 4,5:1).
- Tombol ikon wajib `aria-label`; tabel wajib `<th scope="col">` (dan `scope="row"` untuk kolom kunci).
- Fokus terlihat: `focus-visible:ring-2` pada semua kontrol interaktif.
- Warna status tidak boleh satu-satunya penanda — sertakan teks (Aman/Waspada/Kritis).
- Pakai kata kerja operator: "Masukkan manifest kedatangan", "Periksa okupansi sekarang", bukan "Unggah BAPLIE"/"Jalankan EWS".

## 7. Struktur kode

```
src/components/  ui.tsx (Badge, Card, Button, ConfirmDialog, Loading, ErrorState)
                 TopBar, KpiStrip, BlockMap, YardCanvas, RecommendationTable,
                 AlertPanel, IngestDialog, ModelCard
src/pages/       Dashboard, Yard, Alerts, Reports
src/lib/         api.ts (fetch + tipe + downloadCsv), hooks.ts (query hooks),
                 router.ts (hash router), types.ts
```

`App.tsx` = shell < 80 baris. Tanpa dependency baru.

## 8. Verifikasi wajib

```powershell
cd apps\web; npx tsc --noEmit -p tsconfig.json
cd services\ml-engine; .\.venv\Scripts\python.exe ui_playbook.py   # 8 skenario + screenshot
```

Screenshot tersimpan di `screenshots/`. Bila gagal: `0 gagal` harus tercetak.
