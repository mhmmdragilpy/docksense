"""Simulasi re-handling: static_manifest vs LightGBM (produksi) vs ENSEMBLE v3.

Sampel identik untuk ketiga strategi; re-handling dihitung dari `exit_ts` aktual
(`ts_unstack_to_truck`), bukan dari label prediksi. Output:
artifacts/experiments/simulate_v3.json — `artifacts/simulation_report.json` tidak disentuh.

Kuantil tiap strategi diambil dari artefak yang ada (tanpa melatih ulang):
  LGB      = `quantile_pre_arrival_strict.joblib`.predict  (persis seperti simulate.py)
  ENSEMBLE = `test_predictions.npz` (kunci `ens_q*`, urutan = test split)

Varian (PLANNING-2 §1.4):
  test   : 10.439 kontainer test (punya `exit_ts` + prediksi ensemble)
  hybrid : irisan head/tail sampel penuh. ~800 kontainer terakhir (28 & 30 Sep) tidak
           punya `TRUCK_OUT` valid -> tidak pernah masuk test; ensemblenya = kuantil LGB.

Setiap sel (irisan, n, seed) memakai undian TERPISAH: n kontainer baru tiap sel.
"""

from __future__ import annotations

import json
import time
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from allocation import DEFAULT_BLOCKS, YardBlockConfig
from features import REGIME_END, clock_features, load_cases, within_period_split
from simulate import TIERS, predict_quantiles, simulate_static, simulate_with_quantiles

ML_ROOT = Path(__file__).resolve().parent
ARTIFACTS = ML_ROOT / "artifacts"
ENS = ARTIFACTS / "experiments" / "ensemble"
OUT = ARTIFACTS / "experiments" / "simulate_v3.json"

LOADS = [1000, 2000, 3000, 5000, 8000]
SEEDS = [42, 7, 2026]
QS = ("q25", "q50", "q75", "q90")
ATTR = ["ts_stack", "case_id", "ctr_size", "ctr_type", "gross_ton", "exit_ts"]
DRAW_SEED = 1026


def load_population() -> tuple[pd.DataFrame, pd.Series, np.ndarray]:
    """Populasi simulasi (urutan `ts_stack`, sama dgn simulate.py) + indeks baris npz per case_id."""
    raw = pd.read_parquet(ML_ROOT / "data" / "processed" / "cases_wide.parquet")
    raw["exit_ts"] = pd.to_datetime(raw["ts_unstack_to_truck"], errors="coerce")
    raw["stack_ts"] = pd.to_datetime(raw["ts_stack"], errors="coerce")
    df = clock_features(load_cases(start=REGIME_END))
    df = df.merge(raw[["case_id", "exit_ts", "stack_ts"]], on="case_id", how="left")
    df = df.dropna(subset=["exit_ts"]).sort_values("stack_ts").reset_index(drop=True)

    _, te = within_period_split(clock_features(load_cases(start=REGIME_END)))
    npz_idx = pd.Series(np.arange(len(te)), index=te["case_id"].to_numpy())
    return df, npz_idx, np.load(ENS / "test_predictions.npz")


def scale_blocks(load: int) -> list[YardBlockConfig]:
    """Kapasitas yard "ukuran n": blok dasar × faktor (maks 4× bay & row).

    Faktor >= 2 mencegah akhir yard penuh ~80 % kedatangan berakhir UNASSIGNED sejak
    n = 2.000 (bottleneck `[:3]` di `YardAllocator.place`). Faktor besar juga memindahkan
    fase uji: alokator menumpuk dulu (tier 2) sebelum menerapkan blok per label, sehingga
    re-handling = 0 begitu kapasitas per blok cukup. ponytail: kapasitas linear terhadap n;
    ganti bila ada data kapasitas yard nyata.
    """
    f = max(1, min(4, int(np.ceil(load / 2000))))
    return [YardBlockConfig(b.block_id, b.max_bays * f, b.max_rows * f, b.max_tiers,
                            b.gate_priority, b.allows_hazard, b.allows_reefer,
                            b.max_stack_weight_ton) for b in DEFAULT_BLOCKS]


def strategy_quantiles(sample: pd.DataFrame, q_lgb: dict, npz: np.ndarray,
                       npz_idx: pd.Series) -> tuple[dict, dict]:
    """(kuantil LGB, kuantil ensemble). Kontainer non-test -> kuantil LGB (hybrid)."""
    idx = npz_idx.reindex(sample["case_id"]).to_numpy()
    ens = {k: q_lgb[k].copy() for k in QS}
    ok = ~np.isnan(idx)
    ii = idx[ok].astype(int)
    for k in QS:
        ens[k][ok] = npz[f"ens_{k}"][ii]
    return q_lgb, ens


def main() -> None:
    t0 = time.time()
    art = joblib.load(ARTIFACTS / "quantile_pre_arrival_strict.joblib")
    th_lgb = joblib.load(ARTIFACTS / "triage_config.joblib")["thresholds"]
    th_ens = json.loads((ENS / "summary.json").read_text())["triage"]["ens"]["thresholds"]

    df, npz_idx, npz = load_population()
    test = df[df["case_id"].isin(set(npz_idx.index))].reset_index(drop=True)
    pops = [("head", "hybrid", df.head(LOADS[-1]).reset_index(drop=True)),
            ("tail", "hybrid", df.tail(LOADS[-1]).reset_index(drop=True))]
    pops += [(f"acak_seed{s}", "test", test) for s in SEEDS]

    rows = []
    exit_map = df.set_index("case_id")["exit_ts"].to_dict()
    for irisan, varian, pop in pops:
        for n in LOADS:
            # undian level-sel: acak = seed milik irisan; head/tail = potongan ujung populasi
            if varian == "hybrid":
                pos = np.sort(pop.sample(n=n, random_state=DRAW_SEED).index.to_numpy())
            else:
                pos = np.sort(pop.sample(n=n, random_state=DRAW_SEED + SEEDS.index(int(irisan.split("seed")[1]))).index.to_numpy())
            sub = pop.iloc[pos].reset_index(drop=True)
            q_lgb, q_ens = strategy_quantiles(sub, predict_quantiles(sub, art), npz, npz_idx)
            blocks = scale_blocks(n)
            res = {"static_manifest": simulate_static(sub, blocks),
                   "LGB": simulate_with_quantiles(sub, blocks, q_lgb, th_lgb, "LGB"),
                   "ENSEMBLE": simulate_with_quantiles(sub, blocks, q_ens, th_ens, "ENSEMBLE")}
            static = res["static_manifest"]
            # Proxy operasional: gerakan di sini hanyalah salah-tumpuk pasangan. Yang dirugikan
            # adalah kontainer ATAS saat kontainer BAWAH keluar jauh lebih dulu. Metrik =
            # jumlah kejadian, ditimbang jam tunggu (>168 j = 3 kontainer; lihat RESULTS §8).
            def wait(stack):
                hours = [(exit_map[stack[i]["container_id"]] - exit_map[stack[j]["container_id"]])
                         .total_seconds() / 3600
                         for i in range(len(stack)) for j in range(i + 1, len(stack))]
                return (sum(1 for h in hours if h > 0),
                        round(sum(1 + h / 168 for h in hours if h > 0), 1))

            blocked = {name: [wait(stack) for stack in res[name]["_stacks"]]
                       for name in ("LGB", "ENSEMBLE")}
            lifo = {name: sum(x[0] for x in v) for name, v in blocked.items()}
            wait_cost = {name: round(sum(x[1] for x in v), 1) for name, v in blocked.items()}
            # ponytail: entri "blocking" bisa nol karena YardAllocator menumpuk dulu sebelum
            # memilih blok per label; diekspos sebagai temuan, bukan disembunyikan.
            red = {}
            for name in ("LGB", "ENSEMBLE"):
                r = res[name]
                red[name] = round(100 * (1 - r["rehandling_moves"] / max(static["rehandling_moves"], 1)), 2)
                rows.append({
                    "irisan": irisan, "varian": varian, "n": n, "strategi": name,
                    "draw_seed": DRAW_SEED if varian == "hybrid" else DRAW_SEED + SEEDS.index(int(irisan.split("seed")[1])),
                    "static_moves": static["rehandling_moves"],
                    "rehandling_moves": r["rehandling_moves"],
                    "per_container": r["rehandling_per_container"],
                    "blocking_wait_cost": wait_cost[name],
                    "blocking_events": lifo[name],
                    "moves_lt_24h_pct": round(100 * (1 - wait_cost[name] / max(r["rehandling_moves"], 1)), 1),
                    "unassigned": r["unassigned"],
                    "reduction_vs_static_pct": red[name],
                    "delta_moves_vs_LGB": r["rehandling_moves"] - res["LGB"]["rehandling_moves"],
                    "delta_reduction_vs_LGB_pp": round(red[name] - red["LGB"], 2),
                    "label_counts": r["label_counts"],
                })
            print(f"{irisan:<14} {n:>5} static={static['rehandling_moves']:>7,} "
                  f"LGB={res['LGB']['rehandling_moves']:>7,} ({red['LGB']:>5.1f}%) "
                  f"ENS={res['ENSEMBLE']['rehandling_moves']:>7,} ({red['ENSEMBLE']:>5.1f}%) "
                  f"wait LGB/ENS={wait_cost['LGB']}/{wait_cost['ENSEMBLE']} "
                  f"unassigned LGB/ENS={res['LGB']['unassigned']}/{res['ENSEMBLE']['unassigned']}")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "loads": LOADS, "seeds_acak": SEEDS, "irisan": ["head", "tail", "acak_seed*"],
        "varian": {"test": "semua kontainer punya prediksi ensemble",
                   "hybrid": "kontainer non-test memakai kuantil LGB"},
        "undian": "sampel acak terpisah per sel (random_state = draw_seed)",
        "tiers": TIERS,
        "kapasitas": "DEFAULT_BLOCKS × faktor ceil(n/2000) (maks 4×)",
        "blocking_wait_cost": "penalti gerakan di simulate.py dihitung ulang sebagai jam tunggu "
                              "kontainer atas per 168 j (sama dengan bobot 3/2/1 di §8)",
        "lifo_violations": "pasangan tumpukan dengan bawah keluar sesudah atas (blocking)",
        "thresholds_lgb": th_lgb, "thresholds_ens": th_ens,
        "rows": rows,
        "elapsed_s": round(time.time() - t0, 1),
    }, indent=2, default=str))
    print(f"\nSaved -> {OUT.relative_to(ML_ROOT)} ({time.time() - t0:.1f} s)")


if __name__ == "__main__":
    main()
