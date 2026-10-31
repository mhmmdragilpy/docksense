"""Simulasi perbandingan re-handling: strategi statis vs prediktif Dock-Sense.

Proxy metrik (didokumentasikan di laporan):
  Untuk setiap tumpukan (bay,row) berisi n kontainer, kontainer yang diambil oleh
  truk pada urutan ke-k dari atas memerlukan pengangkatan kontainer lain di atasnya.
  Biaya ~ (jumlah kontainer yang keluar lebih lambat darinya dalam tumpukan yang sama).

Strategi A (baseline statis): kontainer ditempatkan berurutan sesuai manifest ke
    tumpukan, tanpa memanfaatkan prediksi dwell.
Strategi B (Dock-Sense): alokasi triage FAST/MEDIUM/SLOW + LIFO (kontainer cepat
    berada di tier atas tumpukannya).
"""

from __future__ import annotations

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from allocation import DEFAULT_BLOCKS, YardAllocator
from features import REGIME_END, TARGET, build_matrix, clock_features, load_cases
from train import prepare
from triage import classify, derive_thresholds

ML_ROOT = Path(__file__).resolve().parent
ARTIFACTS = ML_ROOT / "artifacts"

N_SIM = 3000
TIERS = 4


def stack_penalty_exit_times(exit_times: list[pd.Timestamp]) -> int:
    """Jumlah pasangan (a,b) di mana a tertumpuk di atas b tetapi a keluar LEBIH DULU
    dari b? Tidak. Yang dihitung: kontainer yang keluar lebih DULU daripada kontainer
    di bawahnya memaksa kontainer di atasnya diangkat -> re-handling.

    Untuk tumpukan berisi n kontainer (indeks 0 = dasar, n-1 = teratas), re-handling
    terjadi untuk setiap pasangan (i, j) dengan i < j (j di atas i) tetapi
    exit[j] > exit[i] (kontainer di bawah keluar dulu) TIDAK menyebabkan masalah.
    Sebaliknya i di bawah keluar DULU tapi j di atas keluar BELAKANGAN => j menutupi i
    dan harus diangkat. Jadi hitung pasangan (i di bawah, j di atas) dengan
    exit[j] > exit[i].
    """
    n = len(exit_times)
    moves = 0
    for i in range(n):
        for j in range(i + 1, n):
            if exit_times[j] > exit_times[i]:
                moves += 1
    return moves


def simulate_static(sample: pd.DataFrame, blocks) -> dict:
    """Strategi lama: operator menempatkan kontainer berurutan sesuai manifest.
    Kontainer datang ~11 per blok per jam, tumpukan diisi dengan pola round-robin
    tanpa memperhatikan prediksi dwell."""
    order = sample.sort_values("ts_stack").reset_index(drop=True) if "ts_stack" in sample else sample
    stacks: list[list[int]] = [[] for _ in range(max(1, int(len(order) / (TIERS * 0.6))))]

    exit_ts = order["exit_ts"].tolist()
    for pos in range(len(order)):
        for attempt in range(len(stacks)):
            s = stacks[(pos + attempt) % len(stacks)]
            if len(s) < TIERS:
                s.append(pos)
                break
    cost = sum(stack_penalty_exit_times([exit_ts[p] for p in s]) for s in stacks if len(s) > 1)
    return {
        "strategy": "static_manifest",
        "containers": int(len(order)),
        "rehandling_moves": int(cost),
        "rehandling_per_container": round(cost / max(len(order), 1), 3),
        "stacks_used": int(sum(1 for s in stacks if s)),
    }


def predict_quantiles(sample: pd.DataFrame, art) -> dict[str, np.ndarray]:
    """Kuantil LGB (q25..q90) untuk `sample`, dimonotonkan. I/O model terisolasi di sini."""
    spec = art["spec"]
    X = prepare(build_matrix(sample, spec)[0], spec)
    p = np.maximum.accumulate(
        np.vstack([art["models"][q].predict(X) for q in sorted(art["models"])]), axis=0
    )
    return dict(zip(("q25", "q50", "q75", "q90"), p))


def simulate_with_quantiles(sample: pd.DataFrame, blocks,
                            quantiles: dict[str, np.ndarray], thresholds,
                            strategy: str = "docksense_predictive") -> dict:
    """Alokasi + hitung re-handling dari `exit_ts` aktual. Tanpa memanggil model.

    Urutan penempatan = urutan baris `sample`; hanya kuantil/label yang berbeda antar strategi.
    """
    triage = classify(quantiles["q25"], quantiles["q50"], quantiles["q75"],
                      quantiles["q90"], thresholds)

    alloc = YardAllocator(blocks)
    placements = []
    for (_, row), t in zip(sample.iterrows(), triage):
        placements.append(alloc.place({
            "container_id": row["case_id"],
            "ctr_size": row["ctr_size"],
            "ctr_type": row["ctr_type"],
            "gross_ton": row["gross_ton"],
        }, t))

    exit_map = sample.set_index("case_id")["exit_ts"].fillna(pd.Timestamp.max).to_dict()
    cost = 0
    for stack in alloc.stacks.values():
        if len(stack) <= 1:
            continue
        cost += stack_penalty_exit_times([exit_map[c["container_id"]] for c in stack])

    by_label = pd.Series([x.label for x in placements if x.block_id != "UNASSIGNED"]).value_counts()
    return {
        "strategy": strategy,
        "containers": int(len(sample)),
        "rehandling_moves": int(cost),
        "rehandling_per_container": round(cost / max(len(sample), 1), 3),
        "unassigned": int(sum(1 for x in placements if x.block_id == "UNASSIGNED")),
        "label_counts": {k: int(v) for k, v in by_label.items()},
        "occupancy": alloc.snapshot(),
        "_stacks": [stack for stack in alloc.stacks.values() if stack],
    }


def simulate_docksense(sample: pd.DataFrame, blocks, art, thresholds) -> dict:
    return simulate_with_quantiles(sample, blocks, predict_quantiles(sample, art), thresholds)


def main() -> None:
    art = joblib.load(ARTIFACTS / "quantile_pre_arrival_strict.joblib")
    raw = pd.read_parquet(ML_ROOT / "data" / "processed" / "cases_wide.parquet")
    raw["exit_ts"] = pd.to_datetime(raw["ts_unstack_to_truck"], errors="coerce")
    raw["stack_ts"] = pd.to_datetime(raw["ts_stack"], errors="coerce")
    df = clock_features(load_cases(start=REGIME_END))
    df = df.merge(raw[["case_id", "exit_ts", "stack_ts"]], on="case_id", how="left")
    sample = df.dropna(subset=["exit_ts"]).sort_values("stack_ts").tail(N_SIM).reset_index(drop=True)

    print(f"Simulasi {len(sample):,} kontainer | {len(DEFAULT_BLOCKS)} blok | tier={TIERS}")
    static = simulate_static(sample, DEFAULT_BLOCKS)
    print(f"  statis     : {static['rehandling_moves']:>7,} gerakan  "
          f"({static['rehandling_per_container']} per kontainer)")

    spec = art["spec"]
    predictive = simulate_docksense(sample, DEFAULT_BLOCKS, art, derive_thresholds())
    print(f"  Dock-Sense : {predictive['rehandling_moves']:>7,} gerakan  "
          f"({predictive['rehandling_per_container']} per kontainer, "
          f"{predictive['unassigned']} unassigned)")

    red = (1 - predictive["rehandling_moves"] / max(static["rehandling_moves"], 1)) * 100
    print(f"  -> reduksi re-handling: {red:.1f}%")

    (ARTIFACTS / "simulation_report.json").write_text(json.dumps({
        "n_simulated": int(len(sample)),
        "tiers": TIERS,
        "static": static,
        "docksense": predictive,
        "reduction_pct": round(float(red), 2),
        "method_note": "Proxy: jumlah pasangan tertindih per tumpukan (bay,row).",
    }, indent=2, default=str))
    print("\nSaved -> artifacts/simulation_report.json")


if __name__ == "__main__":
    main()
