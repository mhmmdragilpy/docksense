# AGENTS.md — DockSense

## Stack (pin versi terbaru, jangan downgrade)

| Layer | Package | Versi |
|---|---|---|
| Web | react / react-dom | 19.3.x |
| Web | vite | 8.4.x |
| Web | @vitejs/plugin-react | 6.3.x (butuh vite 8) |
| Web | tailwindcss + @tailwindcss/vite | 4.3.x |
| Web | typescript | 7.0.x |
| Web | lucide-react | 1.88.x |
| Server | fastify | 5.12.x |
| Server | zod | 4.6.x — ikuti API v4 |
| Server | drizzle-orm / drizzle-kit | 0.45.x / 0.31.x |
| Server | @fastify/cors | 11.x |
| Server | @libsql/client | 0.18.x |
| Server | typescript | 7.0.x |

- Tailwind **v4**: konfigurasi lewat CSS-first (`apps/web/src/index.css` → `@theme {}`), bukan `tailwind.config.js`. `tailwind.config.js` dan `postcss.config.js` tinggal sebagai arsip kosong.
- Tanpa `autoprefixer` dan `postcss` di web: Tailwind v4 dipasang lewat plugin Vite.
- Semua token warna/typografi ada di blok `@theme`. Pakai `bg-bg-page`, `text-text-secondary`, `border-border-subtle`, `bg-accent-solid`, `ring-ring`, `font-mono` — jangan hardcode hex baru. Token mengikuti dua tier yang ada di `index.css` (primitif hue-step → semantik peran).
- ZodError di server ditangani satu tempat (`setErrorHandler` di `src/app.ts`) dan harus menghasilkan **400**, bukan 500.
- Fitur ML yang dipakai model (`ctrType`, `jobDelDoctype`, `leadBaplieAtbHours`) disimpan di tabel `containers`; data lama bernilai null dan UI menampilkannya sebagai "tidak tercatat".
- Ingest butuh ML engine di `127.0.0.1:8000`; tanpa itu `POST /api/containers/batch` balas 502 dan tidak menyimpan apa pun.

## Skill UI/UX & Sistem Desain Terpasang

- `.interface-design/system.md` — **Sistem desain terkunci DockSense** (tangga elevasi OKLCH, radius konsentris, komponen `ui.tsx`, aturan 3D StrictMode). Wajib dibaca sebelum mengedit UI.
- `.opencode/skills/` — `ui-ux-pro-max` (+ `design`, `design-system`, `ui-styling`, `brand`, `banner-design`, `slides`).
- `.agents/skills/` — `impeccable` (Operate mode & Craft Floor), `interface-design`, `ui-craft-dense-dashboard`, `hallmark` (anti-AI-slop gate), + `jakubkrehel/skills` (`better-interface`, `better-accessibility`, `better-layout`, `better-writing`, `better-typography`, `better-colors`, `better-ui`, `interface-review`).

Urutan kerja UI, tanpa tumpang tindih:
1. Baca `.interface-design/system.md` (atau `ui-ux-pro-max` hanya untuk arah baru).
2. Implementasi pakai token yang sudah ada di `apps/web/src/index.css` (`@theme`, tanpa `transition-all`, tanpa hex mentah di TSX UI).
3. Audit dengan `better-interface` / `impeccable` + Playwright visual QA (delegasikan pembacaan screenshot ke subagent read-only).
4. `hallmark audit <path>` sebagai gate anti-AI-slop.

## Memori Proyek & Anti-Halusinasi (Buku Tugas Akhir S-1)

Jaga konteks tetap ramping (progressive disclosure): baca berkas memori spesifik hanya saat dibutuhkan, jangan mengarang angka dari ingatan.
- **Identitas & Jalur Resmi:** **Tugas Akhir S-1** (bukan Tesis) oleh **Muhammad Ragil (NIM `103012300015`)**, Kelas `IF-47-SEAL.01`, Program Studi S-1 Informatika, Fakultas Informatika, **Universitas Telkom, Bandung**. **Jalur resmi: Sidang TA Reguler** (tidak mengikuti conference / publikasi EDAS). SK TA: `1234/AKD9/IF-DEK/2026` (terbit `06 November 2026`, berlaku `14 September 2026 s.d. 13 Maret 2027`). PB1: Eko Darwiyanto, S.T., M.T. (`13680041`); PB2: I Gede Manggala Putra, S.Kom., M.Kom. (`24950017`); Kaprodi S-1 Informatika: **Assoc. Prof. Dr. Mahmud Dwi Sulistiyo, S.T., M.T.** (`13880017`). Abaikan identitas universitas dari skill global lain.
- **Single Source of Truth Buku TA:** baca [docs/THESIS-MEMORY.md](docs/THESIS-MEMORY.md) sebelum menyusun/mengedit `Proposal_Siap_Compile/` atau materi Sidang TA. Buku TA mengikuti penuh `Persiapan_Sidang TA/TEMPLATE BUKU TA FIF.pdf` dan `20250310_SK Dekan_Panduan TA FIF 2025_v4.pdf` (berkas final: `Proposal_Siap_Compile/Buku_TA_103012300015_Muhammad_Ragil.pdf`). Semua angka wajib cocok dengan memori atau JSON asli di `services/ml-engine/artifacts/` (`n_cases = 52.241`, bukan 52.188; pisahkan Eksperimen A Offline DES vs Eksperimen B Online 3D + ISO 668).
- **Glosarium & Daftar Singkatan Resmi:** [docs/GLOSARIUM-DOCKSENSE.md](docs/GLOSARIUM-DOCKSENSE.md).
- **Log Bimbingan & Persiapan Sidang TA:** `Persiapan_Sidang TA/LOG_BIMBINGAN_16_PEKAN_SIPETA_IGRACIAS.md` & `log_bimbingan_16_pekan.csv` (format natural non-teknis sesuai Panduan TA FIF 2025).
- **Aturan Kepatuhan Fisik Yard:** Semua algoritma simulasi & alokasi slot DB wajib mematuhi **ISO 668** (`0` tumpukan vertikal 40ft di atas 20ft maupun sebaliknya). Deploy preset `TERMINAL_10_BLOCKS` menyebar ke seluruh 10 blok (`I, J, K, L, M, O, P, N, Z, YY`).

## Cek wajib sebelum commit

```pwsh
npm run build --workspace=apps/web
npm run build --workspace=apps/server
npm outdated --workspaces   # tidak boleh ada baris baru di kolom Latest
```
