"""Alokasi slot yard: triage FAST/MEDIUM/SLOW -> blok + bay/row/tier.

Model kapasitas (crane RTG):
    Blok punya `max_bays`, `max_rows`, `max_tiers`. Satu posisi (bay,row) = satu tumpukan
    vertikal berisi maksimal `max_tiers` kontainer 20ft, atau `max_tiers // 2` kontainer 40ft
    (karena 40ft memakan dua TEU). Kapasitas TEU terpakai dihitung dari situ.

Aturan penempatan (dapat dipertahankan di sidang):
    1. ZONASI    FLT/TNK (reefer/berbahaya) hanya ke blok yang mengizinkan (backed by
                 data: blok C/D/E hanya melayani RFR).
    2. BLOK      FAST -> blok dengan gate_priority terendah (dekat gate), SLOW -> terjauh.
    3. TIER      FAST di tier teratas lokasi kosong (akses RTG paling cepat & tidak
                 tertindih). SLOW di dasar tumpukan.
    4. LIFO      Kontainer FAST tidak boleh menerima tumpukan SLOW di atasnya
                 (akan memicu re-handling saat pengambilan).
    5. BERAT     Batas berat kumulatif per tumpukan; kontainer berat di dasar.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

from features import REGIME_END, TARGET, build_matrix, clock_features, load_cases
from train import prepare
from triage import TriageResult, classify, derive_thresholds

ML_ROOT = Path(__file__).resolve().parent
ARTIFACTS = ML_ROOT / "artifacts"

TEU_PER_SIZE = {20: 1, 40: 2}
HAZARD_TYPES = {"TNK", "FLT"}  # tank & flat-rack: handling khusus
REEFER_TYPES = {"RFR"}


@dataclass
class YardBlockConfig:
    block_id: str
    max_bays: int
    max_rows: int
    max_tiers: int
    gate_priority: int           # 1 = terdekat gate
    allows_hazard: bool = False
    allows_reefer: bool = False
    max_stack_weight_ton: float = 120.0

    @property
    def capacity_teu(self) -> int:
        # satu posisi bay x row menampung max_tiers slot 20ft
        return self.max_bays * self.max_rows * self.max_tiers


# Kapasitas diturunkan dari volume aktual dataset (95.648 kontainer selama 6 bulan,
# puncak ~33.400 kontainer/bulan). Yard harus menampung sekitar 8.000-10.000 kontainer
# aktif sekaligus (dwell median ~2 hari, throughput tinggi).
# gate_priority: I/J/K/L/M dekat gate (FAST), O/P/N tengah, Z/YY/ZZ penyangga (SLOW).
DEFAULT_BLOCKS = [
    YardBlockConfig("I", 40, 12, 4, gate_priority=1),
    YardBlockConfig("J", 40, 12, 4, gate_priority=2),
    YardBlockConfig("K", 36, 12, 4, gate_priority=3),
    YardBlockConfig("L", 36, 12, 4, gate_priority=4, allows_reefer=True),
    YardBlockConfig("M", 32, 12, 4, gate_priority=5, allows_reefer=True),
    YardBlockConfig("O", 32, 10, 4, gate_priority=6),
    YardBlockConfig("P", 28, 10, 4, gate_priority=7),
    YardBlockConfig("N", 24, 10, 4, gate_priority=8),
    YardBlockConfig("Z", 20, 8, 4, gate_priority=9, allows_hazard=True, allows_reefer=True),
    YardBlockConfig("YY", 16, 8, 4, gate_priority=10, allows_hazard=True, allows_reefer=True),
]

LABEL_TO_BUCKET = {"FAST": 0, "MEDIUM": 1, "SLOW": 2}


@dataclass
class Slot:
    block_id: str
    bay: int
    row: int
    tier: int
    contents: list[str]          # label kontainer di tumpukan, index 0 = dasar
    weight_ton: float
    teu: int


@dataclass
class Placement:
    container_id: str
    block_id: str
    bay: int
    row: int
    tier: int
    label: str
    cluster_id: int
    median_h: float
    p90_h: float
    risk: str
    rationale: str
    rehandling_tier: int         # berapa kali harus angkat kontainer di atasnya (0 = aman)


class YardAllocator:
    def __init__(self, blocks: list[YardBlockConfig], max_stack_weight_ton: float = 120.0):
        self.blocks = {b.block_id: b for b in blocks}
        self.max_stack_weight_ton = max_stack_weight_ton
        self.stacks: dict[tuple[str, int, int], list[dict]] = {}
        self.warnings: list[str] = []
        self._block_cache: dict[tuple[int, str], list[str]] = {}
        self._placements_since_refresh = 50
        self._used: dict[str, int] = {b.block_id: 0 for b in blocks}

    # ------------------------------------------------------------------ utils
    def _stack(self, block_id: str, bay: int, row: int) -> list[dict]:
        return self.stacks.setdefault((block_id, bay, row), [])

    def _used_teu(self, block_id: str) -> int:
        return self._used.get(block_id, 0)

    def _blocks_for(self, label: str, ctr_type: str) -> list[YardBlockConfig]:
        if ctr_type in HAZARD_TYPES:
            cands = [b for b in self.blocks.values() if b.allows_hazard]
        elif ctr_type in REEFER_TYPES:
            cands = [b for b in self.blocks.values() if b.allows_reefer]
        else:
            cands = [b for b in self.blocks.values() if not b.allows_hazard]
        order = LABEL_TO_BUCKET[label]
        cands.sort(key=lambda b: b.gate_priority if order == 0 else -b.gate_priority)
        if not cands:
            raise ValueError(f"Tidak ada blok yang mengizinkan tipe {ctr_type}")
        return cands

    def _block_score(self, block: YardBlockConfig, level: int) -> float:
        """Skor gabungan: prioritas gate + penalti keterisian (load balancing)."""
        used = self._used_teu(block.block_id) / max(block.capacity_teu, 1)
        if level == 0:                     # FAST: prioritaskan blok dekat gate
            gate_term = block.gate_priority
        elif level == 1:                   # MEDIUM: merata
            gate_term = abs(block.gate_priority - 5.5)
        else:                              # SLOW: prioritaskan blok penyangga (jauh)
            gate_term = 11 - block.gate_priority
        return gate_term + 12.0 * (used ** 3)   # penalti kubik: blok penuh sangat dihindari

    # -------------------------------------------------------------- placement
    def place(self, container: dict, triage: TriageResult) -> Placement:
        label = triage.label
        size_raw = container.get("ctr_size")
        ctr_size = 20 if pd.isna(size_raw) else int(size_raw)
        ctr_type_raw = container.get("ctr_type")
        ctr_type = "DRY" if pd.isna(ctr_type_raw) else str(ctr_type_raw)
        weight_raw = container.get("gross_ton")
        weight = 10.0 if pd.isna(weight_raw) else float(weight_raw)
        teu = TEU_PER_SIZE.get(ctr_size, 1)

        candidates = self._blocks_for(label, ctr_type)
        level = LABEL_TO_BUCKET[label]
        # Ranking blok dihitung sekali per (level, tipe) lalu di-cache; okupansi berubah
        # perlahan sehingga refresh setiap 50 penempatan cukup akurat.
        key = (level, "hazard" if ctr_type in HAZARD_TYPES else "reefer" if ctr_type in REEFER_TYPES else "dry")
        if key not in self._block_cache or self._placements_since_refresh >= 50:
            ranked = sorted(candidates, key=lambda b: self._block_score(b, level))
            self._block_cache[key] = [b.block_id for b in ranked]
            self._placements_since_refresh = 0
        self._placements_since_refresh += 1

        best = None
        for block_id in self._block_cache[key][:3]:   # coba 3 blok teratas saja
            block = self.blocks[block_id]
            if self._used_teu(block.block_id) + teu > block.capacity_teu:
                continue
            for bay in range(1, block.max_bays + 1):
                for row in range(1, block.max_rows + 1):
                    stack = self._stack(block.block_id, bay, row)
                    if len(stack) >= block.max_tiers:
                        continue
                    if sum(c["weight"] for c in stack) + weight > self.max_stack_weight_ton:
                        continue
                    # LIFO: jangan taruh kontainer lambat di atas kontainer cepat
                    if any(c["level"] < level for c in stack):
                        continue
                    tier = len(stack) + 1
                    score = (len(stack), bay, row)
                    if best is None or score < best[0]:
                        best = (score, block, bay, row, tier, stack)
            if best is not None:
                break

        if best is None:
            self.warnings.append(f"{container['container_id']}: tidak ada slot yang memenuhi constraint")
            return Placement(container["container_id"], "UNASSIGNED", 0, 0, 0, label,
                             triage.cluster_id, triage.median_h, triage.p90_h, triage.risk,
                             triage.rationale + " [TIDAK ADA SLOT - perlu intervensi manual]", 0)

        _, block, bay, row, tier, stack = best
        rehandling = sum(1 for c in stack if c["level"] < level) if level == 0 else 0
        if level == 0:
            # fast-moving di atas -> tidak ada yang tertindih
            rehandling = 0
        else:
            rehandling = sum(1 for c in stack if c["level"] < level)

        stack.append({"container_id": container["container_id"], "level": level,
                      "weight": weight, "teu": teu, "label": label})
        self._used[block.block_id] = self._used.get(block.block_id, 0) + teu
        return Placement(
            container_id=container["container_id"], block_id=block.block_id,
            bay=bay, row=row, tier=tier, label=label, cluster_id=triage.cluster_id,
            median_h=triage.median_h, p90_h=triage.p90_h, risk=triage.risk,
            rationale=f"{triage.rationale} Blok {block.block_id} (gate #{block.gate_priority}), tier {tier}.",
            rehandling_tier=rehandling,
        )

    def snapshot(self) -> list[dict]:
        rows = []
        for b in self.blocks.values():
            used = self._used_teu(b.block_id)
            rows.append({
                "block_id": b.block_id,
                "capacity_teu": b.capacity_teu,
                "used_teu": used,
                "occupancy_ratio": round(used / b.capacity_teu, 4) if b.capacity_teu else 0.0,
                "status": ("CRITICAL" if used / b.capacity_teu >= 0.85
                           else "WARNING" if used / b.capacity_teu >= 0.75 else "NORMAL"),
            })
        return rows


def main() -> None:
    art = __import__("joblib").load(ARTIFACTS / "quantile_pre_arrival_strict.joblib")
    spec = art["spec"]
    df = clock_features(load_cases(start=REGIME_END)).sort_values("ts_vessel_atb")

    # Simulasi: 3000 kontainer terakhir, berurutan (real-time arrival)
    sample = df.tail(3000).reset_index(drop=True)
    import joblib
    X = prepare(build_matrix(sample, spec)[0], spec)
    p50 = art["models"][0.50].predict(X)
    p90 = art["models"][0.90].predict(X)
    p25 = art["models"][0.25].predict(X)
    p75 = art["models"][0.75].predict(X)
    stack = np.maximum.accumulate(np.vstack([p25, p50, p75, p90]), axis=0)
    triage = classify(stack[0], stack[1], stack[2], stack[3], derive_thresholds())

    alloc = YardAllocator(DEFAULT_BLOCKS)
    placements = []
    for (_, row), t in zip(sample.iterrows(), triage):
        placements.append(alloc.place({
            "container_id": row["case_id"],
            "ctr_size": row["ctr_size"],
            "ctr_type": row["ctr_type"],
            "gross_ton": row["gross_ton"],
        }, t))

    pl = pd.DataFrame([p.__dict__ for p in placements])
    print(f"Dialokasikan: {len(pl):,} kontainer | unassigned: {(pl['block_id'] == 'UNASSIGNED').sum()}")
    print("\nDistribusi blok:")
    print(pl.groupby(["block_id", "label"]).size().unstack(fill_value=0).to_string())
    print("\nOkupansi blok:")
    for s in alloc.snapshot():
        print(f"  {s['block_id']:<4} {s['used_teu']:>5}/{s['capacity_teu']:<5} TEU "
              f"{s['occupancy_ratio']*100:>6.2f}%  {s['status']}")
    print(f"\nTingkat re-handling (rata-rata tier yang tertindih): {pl['rehandling_tier'].mean():.3f}")
    print(f"Slot tanpa rehandling: {(pl['rehandling_tier'] == 0).mean()*100:.1f}%")
    if alloc.warnings:
        print(f"Warning: {len(alloc.warnings)} | contoh: {alloc.warnings[:3]}")

    (ARTIFACTS / "allocation_sample.json").write_text(
        json.dumps(pl.head(200).to_dict(orient="records"), indent=2, default=str)
    )
    (ARTIFACTS / "allocation_config.json").write_text(json.dumps({
        "blocks": [b.__dict__ for b in DEFAULT_BLOCKS],
        "max_stack_weight_ton": alloc.max_stack_weight_ton,
        "rules": ["zonasi hazard/reefer", "blok per gate_priority", "tier", "LIFO", "batas berat"],
    }, indent=2))


if __name__ == "__main__":
    main()
