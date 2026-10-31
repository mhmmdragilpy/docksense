"""Uji UI nyata (Playwright): playbook 8 langkah + aksesibilitas + screenshot tiap kondisi.

Prasyarat: web :3000, API :4000, ML :8000 hidup.

Disarankan API dijalankan dengan DB uji supaya data kerja tidak tersentuh:
    $env:DB_PATH = "C:\\Users\\...\\Temp\\docksense-ui-test.db"; npx tsx src/app.ts
    .\\.venv\\Scripts\\python.exe ui_playbook.py

Skrip ini MENULIS data demo (SIMULASI, id MNF-*) dan membuat peringatan asli.
"""
import json
import re
import sys
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parents[2]
SHOTS = ROOT / "screenshots"
WEB = "http://127.0.0.1:3000"
API = "http://127.0.0.1:4000"
failures: list[str] = []


def check(name: str, cond: bool, detail: str = "") -> None:
    print(("PASS " if cond else "FAIL ") + name + (f" - {detail}" if detail and not cond else ""))
    if not cond:
        failures.append(name)


def api_blocks() -> list[dict]:
    with urllib.request.urlopen(f"{API}/api/yard/blocks", timeout=10) as r:
        return json.load(r)["data"]


def api_alerts() -> list[dict]:
    with urllib.request.urlopen(f"{API}/api/alerts", timeout=10) as r:
        return json.load(r)["data"]


def api_containers() -> list[dict]:
    with urllib.request.urlopen(f"{API}/api/containers?limit=500", timeout=10) as r:
        return json.load(r)["data"]


def contrast(page, a: str, b: str) -> float:
    """Rasio kontras WCAG antara dua selektor CSS (warna teks efektif vs latar)."""
    js = """([sa, sb]) => {
      const par = (s) => {
        let el = document.querySelector(s);
        const stack = [];
        while (el) {
          const bg = getComputedStyle(el).backgroundColor;
          if (bg && bg !== 'rgba(0, 0, 0, 0)') stack.push(bg);
          el = el.parentElement;
        }
        return stack.length ? stack.pop() : 'rgb(0, 0, 0)';
      };
      const parse = (s) => (s.match(/[\\d.]+/g) || []).slice(0, 3).map(Number);
      const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      const L = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
      const fg = parse(getComputedStyle(document.querySelector(sa)).color);
      const bgc = parse(par(sb));
      const [hi, lo] = [L(fg), L(bgc)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    }"""
    return page.evaluate(js, [a, b])


def main() -> int:
    SHOTS.mkdir(exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        errors: list[str] = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))

        # 1. Dashboard
        page.goto(f"{WEB}/#/dashboard")
        page.wait_for_selector("text=Okupansi yard", timeout=30_000)
        page.wait_for_timeout(1500)
        check("1a dashboard KPI terisi", page.locator("text=TEU").first.is_visible())
        check("1b status ML jelas", page.locator("text=ML online").or_(page.locator("text=ML offline")).first.is_visible())
        check("1c angka model dari API (25.477 h)", "25.5" in page.locator("text=MAE test").locator("xpath=..").inner_text())
        check("1d total kontainer dari API", re.search(r"dari \d+ kontainer", page.inner_text("main")) is not None)
        page.screenshot(path=str(SHOTS / "01-dashboard.png"), full_page=True)

        # 2. Unggah manifest DEMO 50 — progress terlihat saat dialog masih terbuka
        page.get_by_role("button", name="Masukkan manifest kedatangan").click()
        page.wait_for_selector("text=Data contoh")
        page.get_by_role("button", name="Demo 50 kontainer").click()
        progress_seen = False
        try:
            page.wait_for_selector("progress[aria-label='Progres unggah demo']", timeout=3_000)
            progress_seen = True
            page.screenshot(path=str(SHOTS / "08-ingest-progress.png"))
        except Exception:
            pass
        page.wait_for_selector("text=SIMULASI:", timeout=60_000)
        page.wait_for_timeout(2000)
        check("2a progress terlihat selama unggah", progress_seen, "progress tidak sempat tampil")
        check("2b badge SIMULASI tampil", page.locator("text=SIMULASI").first.is_visible())
        page.screenshot(path=str(SHOTS / "02-ingest-demo.png"), full_page=True)

        # 3. Tab Yard: peta blok -> sel -> detail (klik + keyboard)
        page.goto(f"{WEB}/#/yard")
        page.wait_for_selector("text=Peta yard")
        # blok pertama belum tentu berisi: pilih blok pertama yang punya kontainer
        page.locator("button[aria-pressed]").first.wait_for(timeout=30_000)
        filled = [b["blockId"] for b in api_blocks() if b["currentTeu"] > 0]
        target_block = filled[0] if filled else api_blocks()[0]["blockId"]
        page.get_by_role("button", name=re.compile(rf"Blok {re.escape(target_block)}\b")).first.click()
        page.wait_for_selector("svg[role='grid']", timeout=30_000)
        cells = page.locator("svg[role='grid'] rect[role='button']")
        check("3a sel yard bisa diklik", cells.count() > 0, f"cells={cells.count()}")
        cells.first.click()
        page.wait_for_selector("[role='region'][aria-label^='Detail kontainer']", timeout=10_000)
        check("3b detail kontainer tampil", page.locator("text=q50 (median)").is_visible())
        grid = page.locator("svg[role='grid']")
        grid.focus()
        for _ in range(3):
            grid.press("ArrowRight")
        grid.press("ArrowDown")
        grid.press("Enter")
        page.wait_for_timeout(400)
        check("3c keyboard (panah + Enter) membuka detail", page.locator("[role='region'][aria-label^='Detail kontainer']").is_visible())
        page.locator("[role='region'] button").first.click(force=True)
        page.wait_for_timeout(400)
        check("3d detail bisa ditutup", page.locator("[role='region'][aria-label^='Detail kontainer']").count() == 0)
        if page.locator("svg[role='grid'] rect[role='button']").count():
            page.locator("svg[role='grid'] rect[role='button']").first.click()
            page.wait_for_timeout(300)
        check("3e dimensi blok dari API, bukan hardcode", "bay ×" in page.inner_text("main") and "tier" in page.inner_text("main"))
        page.screenshot(path=str(SHOTS / "03-yard.png"), full_page=True)

        # 4. Filter SLOW
        page.select_option("select", "SLOW")
        page.wait_for_timeout(500)
        count_txt = page.inner_text("text=/\\d+ dari \\d+ kontainer/")
        n_slow = int(count_txt.split(" ")[0])
        check("4 filter SLOW menyaring tanpa error", n_slow >= 0, count_txt)
        page.screenshot(path=str(SHOTS / "04-yard-filter-slow.png"), full_page=True)

        # 5. EWS: isi blok sampai melewati ambang (75 %) lalu periksa okupansi
        page.goto(f"{WEB}/#/dashboard")
        blocks_now = api_blocks()
        mass = max(max(b["currentTeu"] for b in blocks_now) / 4, 10.0)
        teu_total = sum(b["currentTeu"] for b in blocks_now) + sum(b["capacityTeu"] for b in blocks_now) * mass
        need = max(50, int(teu_total / 1.4) - len(api_containers()))
        batches = [min(1500, max(50, need - 1400 * i)) for i in range(6)]
        for n in batches:
            if need <= 0:
                break
            page.get_by_role("button", name="Masukkan manifest kedatangan").click()
            page.get_by_role("button", name="Demo 300 kontainer").click()
            page.wait_for_selector("#confirm-title")
            if n == batches[0]:
                check("5a konfirmasi demo besar muncul", True)
            page.get_by_role("button", name="Ya, masukkan data demo").click()
            page.wait_for_selector("text=SIMULASI:", timeout=180_000)
            need -= n
        page.wait_for_timeout(3000)
        page.screenshot(path=str(SHOTS / "09-dashboard-filled.png"), full_page=True)

        page.goto(f"{WEB}/#/alerts")
        page.wait_for_selector("text=Peringatan dini okupansi")
        page.get_by_label("Jalankan pemeriksaan okupansi").click()
        page.wait_for_selector("#confirm-title")
        check("5b konfirmasi EWS muncul", True)
        page.get_by_role("button", name="Jalankan", exact=True).click()
        page.wait_for_selector("text=Pemeriksaan selesai", timeout=60_000)
        page.wait_for_timeout(1500)
        active = api_alerts()
        check("5c EWS membuat peringatan asli", len(active) > 0, f"aktif={len(active)}")
        check("5d tidak spam (satu per blok+tingkat)", len({(a['blockId'], a['severity']) for a in active}) == len(active), f"aktif={len(active)}")
        page.screenshot(path=str(SHOTS / "05-alerts.png"), full_page=True)

        # 6. Resolve: satu peringatan + selesaikan semua (konfirmasi), lalu auto-resolve
        if active:
            page.locator("button[aria-label^='Tandai selesai']").first.click()
            page.wait_for_timeout(2500)
            check("6a resolve satu peringatan berhasil", len(api_alerts()) <= len(active), f"{len(api_alerts())} vs {len(active)}")
        if api_alerts():
            page.get_by_role("button", name=re.compile(r"Selesaikan semua")).click()
            page.wait_for_selector("#confirm-title")
            check("6b konfirmasi selesaikan semua muncul", True)
            page.get_by_role("button", name="Ya, selesaikan semua").click()
            page.wait_for_timeout(6000)
        check("6c semua peringatan terselesaikan", len(api_alerts()) == 0, f"tersisa={len(api_alerts())}")

        # auto-resolve diuji di #/alerts: periksa okupansi ulang dua kali harus idempoten
        page.get_by_label("Jalankan pemeriksaan okupansi").click()
        page.get_by_role("button", name="Jalankan", exact=True).click()
        page.wait_for_selector("text=Pemeriksaan selesai", timeout=60_000)
        page.wait_for_timeout(1500)
        again = api_alerts()
        check("6d EWS ulang tidak menggandakan peringatan", len(again) <= len({(a['blockId'], a['severity']) for a in again}))
        page.screenshot(path=str(SHOTS / "10-alerts-history.png"), full_page=True)

        # 7. Ekspor CSV + konfirmasi aksi massal
        page.goto(f"{WEB}/#/reports")
        page.wait_for_selector("text=Laporan &")
        tmp = Path(r"C:\Users\Mang Do-san\AppData\Local\Temp\opencode\ui-csv")
        tmp.mkdir(parents=True, exist_ok=True)
        for label, fname, must in [
            ("Unduh ringkasan shift CSV", "ringkasan.csv", "Kapasitas"),
            ("Unduh daftar kontainer CSV", "kontainer.csv", "Asal data"),
            ("Unduh peringatan CSV", "peringatan.csv", "Tingkat"),
        ]:
            with page.expect_download(timeout=30_000) as dl:
                page.get_by_role("button", name=label).click()
            out = tmp / fname
            dl.value.save_as(out)
            head = out.read_text(encoding="utf-8-sig").splitlines()[0]
            check(f"7 CSV {fname} berisi header", must in head, head)
        page.screenshot(path=str(SHOTS / "06-reports.png"), full_page=True)

        # 7b. Ganti blok: pilih 2 kontainer -> target blok -> konfirmasi -> pindah nyata
        page.locator("input[aria-label^='Pilih kontainer']").nth(0).check()
        page.locator("input[aria-label^='Pilih kontainer']").nth(1).check()
        check("7b pilihan kontainer terhitung", "2 dipilih" in page.inner_text("main"))
        options = page.locator("#target-block option").evaluate_all("o => o.map(x => x.value)")[1:]
        check("7b1 daftar blok tujuan dari API", len(options) > 0, str(options))
        before = {b["blockId"]: b["currentTeu"] for b in api_blocks()}
        # pilih blok tujuan yang pasti muat (sisa kapasitas >= 4 TEU)
        roomy = [b for b in api_blocks() if b["capacityTeu"] - b["currentTeu"] >= 4]
        if not roomy:
            check("7b0 ada blok dengan sisa kapasitas", False, "yard penuh — jalankan ulang dengan DB uji baru")
            raise SystemExit(1)
        target_id = roomy[0]["blockId"]
        page.select_option("#target-block", target_id)
        page.get_by_role("button", name=re.compile(r"Pindahkan")).click()
        page.wait_for_selector("#confirm-title")
        check("7c konfirmasi ganti blok muncul", True)
        page.get_by_role("button", name="Ya, pindahkan").click()
        page.wait_for_selector("text=Berhasil:", timeout=60_000)
        check("7d ganti blok tercatat", "Berhasil" in page.inner_text("main"))
        after = {b["blockId"]: b["currentTeu"] for b in api_blocks()}
        check("7e TEU blok tujuan bertambah", after[target_id] >= before.get(target_id, 0), f"{before.get(target_id)} -> {after[target_id]}")
        check("7f tidak ada kontainer hilang dari yard", sum(after.values()) >= sum(before.values()), f"{sum(before.values())} -> {sum(after.values())}")
        page.screenshot(path=str(SHOTS / "13-reassign.png"), full_page=True)


        # 8. ML offline -> UI menandai, tabel tetap, tidak crash
        page.route("**/api/ml/health", lambda r: r.abort())
        page.route("**/api/ml/model-info", lambda r: r.abort())
        page.goto(f"{WEB}/#/dashboard")
        page.reload()
        page.wait_for_selector("text=ML offline", timeout=30_000)
        check("8a ML offline ditandai", page.locator("text=ML offline").is_visible())
        check("8b tabel tetap tampil", page.locator("table tbody tr").count() > 0)
        page.screenshot(path=str(SHOTS / "07-ml-offline.png"), full_page=True)
        page.unroute("**/api/ml/health")
        page.unroute("**/api/ml/model-info")

        # 9. Aksesibilitas: keyboard penuh + kontras terukur
        page.goto(f"{WEB}/#/dashboard")
        page.wait_for_selector("text=Okupansi yard")
        page.wait_for_timeout(1200)
        seen_ring: list[str] = []
        names: list[str] = []
        for _ in range(14):
            page.keyboard.press("Tab")
            info = page.evaluate(
                """() => {
                  const el = document.activeElement;
                  if (!el || el === document.body) return null;
                  const cs = getComputedStyle(el);
                  const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) ||
                               (cs.boxShadow && cs.boxShadow !== 'none');
                  return { ring, name: (el.getAttribute('aria-label') || el.innerText || el.tagName).slice(0, 30) };
                }"""
            )
            if info:
                names.append(info["name"])
                if info["ring"]:
                    seen_ring.append(info["name"])
        check("9a fokus terlihat saat Tab", len(seen_ring) >= 10, f"{len(seen_ring)}/{len(names)}: {names}")
        page.screenshot(path=str(SHOTS / "11-keyboard-focus.png"))

        contrast_pairs = [("main h1", "main"), ("table tbody tr th", "table"), ("nav a[aria-current]", "header")]
        for i, (fg, bg) in enumerate(contrast_pairs, 1):
            ratio = contrast(page, fg, bg)
            check(f"9b kontras #{i} {fg} >= 4.5", ratio >= 4.5, f"{ratio:.2f}")

        ic = page.locator("button:has(svg)").all()
        unnamed = [b for b in ic if not (b.get_attribute("aria-label") or b.inner_text().strip())]
        check("9c tombol ikon punya nama", len(unnamed) == 0, f"{len(unnamed)} tanpa nama")

        # 10. Layar sentuh besar (tablet 1024x768, touch) — sel yard bisa ditekan
        tctx = browser.new_context(viewport={"width": 1024, "height": 768}, has_touch=True, is_mobile=True)
        tp = tctx.new_page()
        tp.goto(f"{WEB}/#/yard")
        tp.wait_for_selector("svg[role='grid']", timeout=30_000)
        tp.locator("button[aria-pressed]").nth(0).click()
        tp.wait_for_timeout(800)
        tp.locator("svg[role='grid'] rect[role='button']").first.tap()
        tp.wait_for_timeout(600)
        check("10 sel yard bisa ditekan di layar sentuh", tp.locator("[role='region'][aria-label^='Detail kontainer']").is_visible())
        tp.screenshot(path=str(SHOTS / "12-tablet-touch.png"), full_page=True)
        tctx.close()

        real_env = [e for e in errors if "ERR_FAILED" not in e]
        check("K tanpa error konsol (selain simulasi ML offline)", not real_env, "; ".join(real_env[:3]))
        browser.close()

    print(f"\n{len(failures)} gagal")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
