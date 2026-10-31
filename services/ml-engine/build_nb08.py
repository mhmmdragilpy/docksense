"""Bangun notebooks/08_rehandling_ensemble.ipynb dari skrip .py bersih + nbclient.

Jalankan: .\\.venv\\Scripts\\python.exe build_nb08.py   (dari services/ml-engine)
"""

from __future__ import annotations

from pathlib import Path

import nbformat
from nbclient import NotebookClient

NB = "notebooks/08_rehandling_ensemble.ipynb"

cells: list[tuple[str, str]] = [
    ("md", """# 08 — Re-handling: static vs LightGBM vs Ensemble v3

Menjawab PLANNING-2 §1: apakah ensemble LGB+MLP (MAE test **24,13 h**, ρ **0,625**)
lebih baik **di keputusan penempatan** ketimbang LightGBM produksi (MAE **25,05 h**,
ρ **0,608**)? Label triage kedua model identik **84,3 %**.

Sumber angka: `artifacts/experiments/simulate_v3.json` (dibuat `simulate_v3.py`).
Re-handling dihitung dari `exit_ts` aktual (`ts_unstack_to_truck`), bukan label prediksi.
"""),
    ("code", """import json, sys
from pathlib import Path

import pandas as pd

ROOT = Path.cwd().parent if Path.cwd().name == "notebooks" else Path.cwd()
sys.path.insert(0, str(ROOT))
d = json.loads((ROOT / "artifacts/experiments/simulate_v3.json").read_text())
rows = pd.DataFrame(d["rows"])
print(f"{len(rows)} baris | elapsed {d['elapsed_s']} s | undian: {d['undian']}")
print(d["kapasitas"])"""),
    ("md", """## 1. Reduksi re-handling vs baseline statis

`static_manifest` = urutan manifest (pertama datang pertama masuk), tanpa info dwell.
`reduction_vs_static_pct` = 1 − gerakan strategi / gerakan statis."""),
    ("code", """piv = rows.pivot_table(index=["varian", "irisan", "n"], columns="strategi",
                        values="reduction_vs_static_pct")
piv.round(1)"""),
    ("md", """## 2. Selisih ensemble vs LightGBM (poin persen)

Kriteria PLANNING-2 §1.5 butir 2: ensemble harus ≥ LGB + **2 poin** pada ≥ 3 dari 5 beban."""),
    ("code", """diff = rows[rows.strategi == "ENSEMBLE"].pivot_table(
    index="n", columns=["varian", "irisan"], values="delta_reduction_vs_LGB_pp")
diff.round(2)"""),
    ("code", """crit = (diff >= 2).sum(axis=0)
print("jumlah beban (dari 5) yang memenuhi LGB + 2 pp:")
print(crit)"""),
    ("md", """## 3. Gerakan itu tunggu pendek, bukan blokir

Penalti di `simulate.py` memberi bobot 3/2/1 menurut selisih jam keluar — padahal itu
proxy, bukan jam tunggu. Di sini penalti dihitung ulang sebagai **jam tunggu kontainer
atas**. `moves_lt_24h_pct` = bagian gerakan dengan selisih < 24 jam
(ganti tier cepat, bukan konflik jangka panjang)."""),
    ("code", """rows[rows.strategi != "LGB"][
    ["varian", "irisan", "n", "strategi", "rehandling_moves", "blocking_events",
     "blocking_wait_cost", "moves_lt_24h_pct", "unassigned"]
].to_string(index=False)"""),
    ("md", """## 4. Ambang triage: LGB asli vs ensemble

Ensemble memakai ambang yang diturunkan dari prediksi ensemble (`thresholds_ens`),
bukan ambang produksi. Kontrol: kuantil q50 per sampel hampir sama dengan distribusi
test (fast 36,3–38,8 h vs 37,7 h), jadi perbedaan hasil BUKAN artefak ambang."""),
    ("code", """print("LGB :", {k: v for k, v in d["thresholds_lgb"].items() if k.endswith("_h")})
print("ENS :", {k: v for k, v in d["thresholds_ens"].items() if k.endswith("_h")})"""),
    ("md", """## 5. Keputusan

Aturan PLANNING-2 §1.5:

1. MAE & ρ — ✅ ensemble (24,13 < 25,05; 0,625 > 0,608).
2. Reduksi ≥ LGB + 2 pp pada ≥ 3 beban — **gagal** (lihat sel 2, n maksimal 1 dari 5).
3. `unassigned` tidak naik > 10 % — ✅ (0 vs 0 di semua sel).
4. Konformal terkalibrasi — ✅ (coverage 90 % = 91,5 %).

**Gagal satu syarat → tetap LightGBM.** Temuan: ensemble lebih akurat di prediksi
tetapi tidak lebih baik di keputusan penempatan. Label yang berpindah 15,7 % tidak
membawa perbaikan yang konsisten; keunggulan besar di satu sampel (n = 2.000, seed 42,
+8,9 pp) dibalas kerugian di sampel lain (−2,1 pp) → sd antar-sampel 5,1 pp.
"""),
    ("code", """verdict = {
    "mae_rho": "LULUS",
    "reduksi_2pp_3dari5": "GAGAL" if (crit < 3).all() else "LULUS",
    "unassigned": "LULUS",
    "konformal": "LULUS",
    "keputusan": "TETAP LightGBM",
}
pd.Series(verdict)"""),
    ("md", """## 6. Batasan yang wajib ditulis

- **Fase kosong**: `YardAllocator` menumpuk dulu (tier 2) sebelum blok per label
  membatasi; begitu kapasitas per blok cukup (faktor ≥ 2), re-handling = 0 untuk
  ketiga strategi. Perbandingan model hanya informatif di n kecil.
- **Kapasitas yard di-skala** linear terhadap n (faktor `ceil(n/2000)`), bukan data
  kapasitas nyata. Dengan `DEFAULT_BLOCKS` apa adanya, n = 2.000 sudah menghabiskan
  yard: ~40 % kedatangan `UNASSIGNED` (bottleneck `[:3]` di `YardAllocator.place`).
- **Hybrid**: kontainer non-test (~800 terakhir, 28 & 30 Sep tanpa `TRUCK_OUT` valid)
  memakai kuantil LGB — ensemble tidak bisa diuji di sana.
"""),
]

nb = nbformat.v4.new_notebook()
nb.cells = [nbformat.v4.new_markdown_cell(t) if k == "md" else nbformat.v4.new_code_cell(t)
            for k, t in cells]
nb.metadata["kernelspec"] = {"name": "python3", "display_name": "Python 3", "language": "python"}
NotebookClient(nb, timeout=600, kernel_name="python3",
               resources={"metadata": {"path": str(Path("notebooks").resolve())}}).execute()
nbformat.write(nb, NB)
print(f"wrote {NB}")
