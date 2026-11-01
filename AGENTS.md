# AGENTS.md — DockSense

## Stack (pin versi terbaru, jangan downgrade)

| Layer | Package | Versi |
|---|---|---|
| Web | react / react-dom | 19.3.x |
| Web | vite | 8.3.x |
| Web | @vitejs/plugin-react | 6.1.x (butuh vite 8) |
| Web | tailwindcss + @tailwindcss/vite | 4.3.x |
| Web | typescript | 7.0.x |
| Web | lucide-react | 1.66.x |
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

## Skill UI/UX terpasang

`.opencode/skills/` — `ui-ux-pro-max` (+ `design`, `design-system`, `ui-styling`, `brand`, `banner-design`, `slides`) — sumber arah desain (style, palette, font, chart).
`.agents/skills/` — `hallmark` (build/audit UI, sloplint) + `jakubkrehel/skills`: `better-interface` (orchestrator), `better-accessibility`, `better-layout`, `better-writing`, `better-typography`, `better-colors`, `better-ui`, `interface-review`.

Urutan kerja, tanpa tumpang tindih:
1. `python .opencode/skills/ui-ux-pro-max/scripts/search.py "<kebutuhan>" --design-system` → keputusan desain.
2. Implementasi pakai token yang sudah ada (Tailwind v4 `@theme`).
3. `better-interface` untuk audit satu layar/flow; `interface-review` untuk diff/PR.
4. `hallmark audit <path>` hanya sebagai gate anti-AI-slop, bukan untuk build halaman baru.

## Cek wajib sebelum commit

```pwsh
npm run build --workspace=apps/web
npm run build --workspace=apps/server
npm outdated --workspaces   # tidak boleh ada baris baru di kolom Latest
```
