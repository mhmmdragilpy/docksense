# DockSense Design System (`.interface-design/system.md`)

Panduan sistem desain yang sudah terkunci untuk seluruh antarmuka web DockSense (`apps/web`). Setiap penambahan layar, komponen, atau revisi UI wajib mengikuti nilai, token, dan pola di dokumen ini agar konsisten lintas sesi.

---

## 1. Arah & Karakter Produk

- **Mode permukaan:** **Operate** (konsol kendali operasional terminal peti kemas 8 jam/shift + alat presentasi/demo interaktif).
- **Rasa antarmuka:** Tenang, presisi, padat-terukur, dan bebas dekorasi berlebih — fokus pada keterbacaan angka (`TEU`, `% okupansi`, `jam dwell`, nomor unik `BIC`), ambang risiko EWS, dan panggung Digital Twin 3D.
- **Sumber referensi aktif:** `apps/web/src/index.css` (Tailwind v4 `@theme` CSS-first), `pbakaus/impeccable` (Operate & Craft Floor), `dammyjay93/interface-design`, `educlopez/ui-craft-dense-dashboard`, dan `ui-ux-pro-max`.

---

## 2. Palet & Tangga Elevasi (OKLCH Hue 255 — Maritime Slate)

Semua warna wajib memakai token semantik di `apps/web/src/index.css` (`@theme`). Dilarang menulis hex mentah di komponen UI TSX (pengecualian khusus material WebGL Three.js di `components/three/`).

### Tangga Permukaan (`sunken < page < surface < raised < hover`)
| Token Semantik | Nilai OKLCH | Peran |
|---|---|---|
| `bg-bg-sunken` | `oklch(0.132 0.014 255)` | Input/select inset, track segmented control, track `ThresholdMeter`, well narasi 3D, `<kbd>` |
| `bg-bg-page` | `oklch(0.165 0.017 255)` | Kanvas halaman utama & TopBar sticky (`bg-bg-page/94 backdrop-blur-md`) |
| `bg-bg-surface` | `oklch(0.205 0.020 255)` | Kartu utama (`Card`), KPI tile, panel blok |
| `bg-bg-raised` | `oklch(0.245 0.022 255)` | Header tabel sticky (`thead`), tombol `neutral`, dialog `<Modal>`, panel detail aktif |
| `bg-bg-hover` | `oklch(0.285 0.024 255)` | Hover baris tabel, tombol `neutral`, item hasil pencarian |

### Garis & Fokus (Translucent Hairline)
- `border-border-subtle`: `oklch(0.97 0.005 255 / 0.08)` — batas kartu & pemisah halus (lolos squint test).
- `border-border-default`: `oklch(0.97 0.005 255 / 0.15)` — batas input, tombol netral, segmented control, modal.
- `border-border-strong`: `oklch(0.97 0.005 255 / 0.27)` — hover kontrol interaktif.
- `ring-ring`: `var(--color-blue-400)` — cincin `:focus-visible` `ring-2` pada seluruh elemen interaktif.

### Hierarki Teks (4 Tingkat)
- `text-text-primary` (`neutral-0`, kontras >14:1) — judul, angka KPI, nomor BIC, isi baris utama.
- `text-text-secondary` (`neutral-300`, kontras >7.5:1) — label, deskripsi pendukung, header kolom tabel.
- `text-text-muted` (`neutral-500`, kontras >5.0:1) — metadata, timestamp sekunder, petunjuk shortcut, status `0 dipilih`.
- `text-text-on-accent` — teks putih bersih di atas `bg-accent-solid` dan `bg-danger-solid`.

### Aksen & Status Semantik
- **Satu aksen primer:** `accent-solid` (`blue-600`), `accent-subtle` (`blue-950`), `accent-border` (`blue-700`), `accent-text` (`blue-300`) — hanya untuk aksi utama (maks. 1 tombol primary per blok aksi), tab aktif, dan sorotan terpilih.
- **Status (selalu berpasangan dengan ikon/label teks, tidak pernah warna saja):**
  - Aman (`safe`): `green-*` — okupansi `<75%`, klaster Cepat (`FAST`), kepatuhan ISO 668.
  - Waspada (`warn`): `amber-*` — okupansi `75%–84%`, XGBoost pembanding, data `SIMULASI`.
  - Kritis / Overflow (`danger`): `red-*` — okupansi `≥85%` / `>100%`, Manual FIFO, antrean `QUEUED`.
  - Klaster Lambat (`slow`): `violet-*` — klaster `SLOW` (C2).

---

## 3. Strategi Kedalaman, Spasi & Tipografi

- **Strategi kedalaman:** **Layered surfaces + whisper-quiet translucent borders** (tanpa drop shadow berat di dark mode; kartu memakai top highlight halus `shadow-[0_1px_0_0_oklch(0.97_0.005_255/0.04)_inset]`).
- **Grid spasi:** kelipatan **4px / 8px** (`gap-2`, `gap-3`, `space-y-4`, `space-y-5`, container `max-w-7xl px-4 md:px-8`).
- **Radius konsentris:**
  - Luar (`Card`, `Modal`, `KpiTile`, panggung 3D): `rounded-xl` (`12px`)
  - Dalam (`FIELD_CLASS`, `Button md`, segmented container, nested well): `rounded-lg` (`8px`)
  - Kontrol kecil (`Button sm`, `Badge`, pill aktif dalam segmented control): `rounded-md` (`6px`)
- **Tipografi:**
  - UI & heading: `"Fira Sans"`, `text-xl` (`20px`, `tracking-[-0.02em]`) untuk `h1`, `text-sm font-semibold` (`14px`, `tracking-[-0.01em]`) untuk `Card` title, `text-xs` (`12px`) untuk data & tabel padat.
  - Kode & angka: `"Fira Code"` dengan `.font-mono { font-variant-numeric: tabular-nums slashed-zero; }` agar angka tidak bergeser dan `0` tidak tertukar `O` pada nomor BIC.
  - `h1, h2, h3 { text-wrap: balance; }`, `p { text-wrap: pretty; }`.
- **Gerak & aksesibilitas:**
  - Kurva: `cubic-bezier(0.23, 1, 0.32, 1)`, durasi `150ms–200ms`.
  - **Dilarang `transition-all`** dan dilarang menganimasikan `width`/`height`/`top`/`left` (gunakan `transform` seperti `scaleX` atau `opacity`/warna).
  - Semua animasi/transisi dijaga `@media (prefers-reduced-motion: no-preference)`.
  - `html, body { overflow-x: clip; scroll-padding-block-start: var(--spacing-chrome); }`.

---

## 4. Pola Komponen Utama (`apps/web/src/components/`)

| Komponen | Lokasi | Spesifikasi Terkunci |
|---|---|---|
| `TopBar` | `components/TopBar.tsx` | Sticky `h-14` desktop (Brand + 6 tab tanpa terpotong pada 1280–1440px + `Cari / Demo` `Ctrl K` + `Demo` + ML dot + Refresh). Mobile `<md`: 2 baris (baris 2: `nav` 6 tab full-width scrollable `bg-bg-sunken/70`, tanpa `Ctrl K`). |
| `DemoTourBar` | `components/DemoTourBar.tsx` | Pita 1 baris opsional (`py-1.5`, toggle dari TopBar), 4 langkah demo siap klik + tombol Sebelumnya/Lanjut. |
| `CommandDemoModal` | `components/CommandDemoModal.tsx` | Native `<dialog.showModal()>` lebar `42rem`, dipicu `Ctrl+K`/`⌘K`, fokus otomatis lewat `inputRef` + `requestAnimationFrame` ke input pencarian BIC + 4 kartu skenario demo 1-klik + 6 halaman (deskripsi pendek tanpa ellipsis). |
| `Card` | `components/ui.tsx` | `rounded-xl border border-border-subtle bg-bg-surface p-4 md:p-5`, mendukung `title`, `subtitle`, `actions`. Hindari kartu bersarang di dalam kartu (pakai inset well `bg-bg-sunken/70`). |
| `Button` | `components/ui.tsx` | Varian `primary \| neutral \| ghost \| danger`; ukuran `md` (`min-h-9 px-3 text-xs rounded-lg`) & `sm` (`min-h-8 px-2.5 text-[11px] rounded-md`); `:active` `scale(0.97)`. |
| `Badge` | `components/ui.tsx` | `rounded-md border px-2 py-0.5 text-[11px] font-medium`, opsional `dot` semantik. |
| `Kbd` | `components/ui.tsx` | `min-h-5 min-w-5 rounded border-border-default bg-bg-sunken font-mono text-[10px]`. Untuk sembunyi responsif, bungkus dengan `<span className="hidden sm:inline-flex"><Kbd>...</Kbd></span>` (hindari bentrok cascade Tailwind v4). |
| `FIELD_CLASS` | `components/ui.tsx` | `min-h-9 rounded-lg border-border-default bg-bg-sunken px-2.5 text-xs` — wajib dipakai semua `<input>` dan `<select>`. |
| `ThresholdMeter` | `components/ui.tsx` | Progressbar aksesibel (`role="progressbar"`) berlatar `bg-bg-sunken` dengan tanda vertikal **75% Waspada** (`warn-text/80`) dan **85% Kritis** (`danger-text/90`), fill GPU-composited `origin-left transition-transform scaleX(...)`. |
| `KpiSkeleton` / `TableSkeleton` | `components/ui.tsx` | Skeleton terstruktur (`ds-skeleton`) menggantikan teks pemuat polos pada KPI dan tabel. |
| Dek 3D `BatchCompareYard3D` | `components/three/BatchCompareYard3D.tsx` | Tinggi kanvas `h-[330px] sm:h-[365px]` agar tombol **Susun Dari Kosong (1 per 1)** + meteran okupansi live + pintasan `Space`/`←`/`→` tampil di atas fold 900px. Label non-BIC memakai `createCalloutBadgeTexture`, sprite BIC dibatasi maks. 5 tanpa tumpang tindih per stack. |

---

## 5. Aturan Teknis 3D & React 19 StrictMode

1. **Siklus hidup tekstur WebGL:** Jangan memanggil `tex.dispose()` di cleanup `useEffect` untuk tekstur hasil `useMemo` (memicu blank texture saat React 19 StrictMode double-mount). Gunakan `prevTexRef` untuk membuang hanya tekstur *lama* saat berganti dan set `tex.needsUpdate = true`.
2. **`frameloop="demand"` wakeup:** Semua `<Canvas frameloop="demand">` wajib menyertakan `<TerminalLighting>` (yang membawa `<SceneWakeup />`) + handler `webglcontextlost` agar frame awal selalu ter-render setelah `<Environment>` siap.
3. **State awal demo atomik:** Flag `initialBuildEmpty` harus dikirim bersama hasil `plan` secara atomik (tanpa mutating ref ganda di `useEffect`) agar aman terhadap StrictMode.

---

## 6. Cek Wajib Sebelum Commit UI

```pwsh
npm run build --workspace=apps/web
npm run build --workspace=apps/server
npm outdated --workspaces
```
Pastikan tidak ada `transition-all`, tidak ada hex mentah di luar `components/three/`, tidak ada `overflow-x` pada viewport 390px, dan seluruh elemen interaktif memiliki `:focus-visible`.
