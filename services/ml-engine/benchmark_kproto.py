"""Benchmarking Re-handling Berbasis Simulasi Kejadian Diskrit (DES) — Kapasitas Setara.

Membandingkan 5 strategi penempatan pada 5 jendela operasional kontigu (Agustus--September 2021)
dengan geometri dan kapasitas yard yang IDENTIK (4 tier, puncak YOR 75% / 80% / 85%) serta
timestamp kedatangan (`ts_stack`) dan pengambilan aktual (`ts_unstack_to_truck`):
  1. static_manifest      : penempatan manual/buta tanpa prediksi dwell (baseline)
  2. kproto_physical_only : K-Prototypes fitur fisik saja (tanpa estimasi dwell)
  3. kproto_with_dwell    : K-Prototypes Dock-Sense (fitur campuran + estimasi dwell LightGBM)
  4. quantile_triage_lgb  : Triage kuantil LightGBM (FAST/MEDIUM/SLOW + LIFO estimasi keluar)
  5. oracle_upper_bound   : Batas atas teoretis (mengetahui waktu keluar aktual)

Setiap kontainer yang keluar dan tertindih oleh k kontainer di atasnya menghasilkan k gerakan
re-handling fisik (relokasi blokir ala Caserta et al., 2012).

Menyimpan hasil ke `artifacts/benchmark_rehandling.json` (kompatibel penuh dengan UI Web & API).
Jalankan: .\\.venv\\Scripts\\python.exe benchmark_kproto.py
"""

from __future__ import annotations

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from kmodes.kprototypes import KPrototypes
from scipy.stats import spearmanr

from features import REGIME_END, TARGET, clock_features, load_cases
from simulate import predict_quantiles
from train_kproto import normalize_shipping_lines, predict_kproto_vectorized
from triage import classify, derive_thresholds

ML_ROOT = Path(__file__).resolve().parent
ARTIFACTS = ML_ROOT / "artifacts"
RANDOM_STATE = 42
TIERS = 4
# (n_containers, target_peak_yor)
SCENARIOS = [
    (1000, 0.75),
    (2000, 0.80),
    (3000, 0.85),
]
WINDOWS = [5000, 15000, 25000, 35000, 42000]


def max_concurrent(sub: pd.DataFrame) -> int:
    ev = []
    for s, e in zip(sub["stack_ts"], sub["exit_ts"]):
        ev.append((s, 1))
        ev.append((e, -1))
    ev.sort(key=lambda x: (x[0], x[1]))
    cur = mx = 0
    for _, d in ev:
        cur += d
        if cur > mx:
            mx = cur
    return mx


def fit_physical_only_kproto(valid: pd.DataFrame) -> dict:
    """Latih K-Prototypes baseline tanpa estimasi dwell (z-score numerik fisik + kategorik)."""
    sub = valid.sample(n=min(6000, len(valid)), random_state=RANDOM_STATE).reset_index(drop=True)
    num = np.nan_to_num(
        sub[["ctr_size", "gross_ton", "lead_baplie_atb_h"]].astype("float64").to_numpy(), nan=0.0
    )
    mu = num.mean(axis=0)
    sd = np.where(num.std(axis=0) == 0, 1.0, num.std(axis=0))
    cat = np.column_stack([
        sub["shipping_line_norm"].astype(str).to_numpy(),
        sub["job_del_doctype"].astype(str).to_numpy(),
    ])
    kp = KPrototypes(
        n_clusters=3, init="Huang", n_init=2, max_iter=25,
        random_state=RANDOM_STATE, n_jobs=1, verbose=0,
    )
    lab = kp.fit_predict(np.hstack([(num - mu) / sd, cat]).astype(object), categorical=[3, 4])
    order = pd.DataFrame({"c": lab, "dwell": sub[TARGET]}).groupby("c")["dwell"].median().sort_values()
    remap = {int(c): int(i) for i, c in enumerate(order.index)}
    medians = [float(order.iloc[i]) for i in range(3)]
    return {
        "mu": mu,
        "sd": sd,
        "c_num": np.asarray(kp.cluster_centroids_[:, :3], dtype="float64"),
        "c_cat": np.asarray(kp.cluster_centroids_[:, 3:], dtype=str),
        "gamma": float(kp.gamma),
        "remap": remap,
        "medians": medians,
    }


def predict_phys_vectorized(phys_model: dict, df_in: pd.DataFrame) -> np.ndarray:
    num = np.nan_to_num(
        df_in[["ctr_size", "gross_ton", "lead_baplie_atb_h"]].astype("float64").to_numpy(), nan=0.0
    )
    ns = (num - phys_model["mu"]) / phys_model["sd"]
    cat = np.column_stack([
        df_in["shipping_line_norm"].astype(str).to_numpy(),
        df_in["job_del_doctype"].astype(str).to_numpy(),
    ])
    d_e = np.sum((ns[:, None, :] - phys_model["c_num"][None, :, :]) ** 2, axis=2)
    d_h = phys_model["gamma"] * np.sum(
        cat[:, None, :] != phys_model["c_cat"][None, :, :], axis=2
    ).astype("float64")
    raw_c = np.argmin(d_e + d_h, axis=1)
    remap = phys_model["remap"]
    return np.array([remap[int(c)] for c in raw_c], dtype=int)


def run_des(
    sub: pd.DataFrame,
    strategy: str,
    pred_dwell_h: np.ndarray,
    labels: list[str],
    total_ground_slots: int,
    max_tiers: int = TIERS,
) -> tuple[int, int, float]:
    """Simulasi kejadian diskrit (DES) dengan kedatangan & keberangkatan aktual serta relokasi blokir."""
    n_fast = max(1, int(round(total_ground_slots * 0.33)))
    n_med = max(1, int(round(total_ground_slots * 0.34)))
    zone_slices = {
        "FAST": list(range(0, n_fast)),
        "MEDIUM": list(range(n_fast, n_fast + n_med)),
        "SLOW": list(range(n_fast + n_med, total_ground_slots)),
    }
    all_slots = list(range(total_ground_slots))
    stacks: list[list[tuple[int, float, str]]] = [[] for _ in range(total_ground_slots)]
    loc: dict[int, int] = {}

    stack_ts_arr = sub["stack_ts"].to_numpy()
    exit_ts_arr = sub["exit_ts"].to_numpy()
    stack_h = stack_ts_arr.astype("datetime64[s]").astype("int64") / 3600.0
    est_exit_h = stack_h + pred_dwell_h

    events = []
    for i in range(len(sub)):
        events.append((stack_ts_arr[i], 1, i))
        events.append((exit_ts_arr[i], 0, i))
    events.sort(key=lambda x: (x[0], x[1], x[2]))

    def place_item(cid_idx: int, exclude_stack: int = -1) -> bool:
        lab = labels[cid_idx]
        est = float(est_exit_h[cid_idx])
        if strategy == "static_manifest":
            cands = [s for s in all_slots if s != exclude_stack and len(stacks[s]) < max_tiers]
            if not cands:
                return False
            best_s = min(cands, key=lambda s: (len(stacks[s]), (s - cid_idx) % total_ground_slots))
            stacks[best_s].append((cid_idx, est, lab))
            loc[cid_idx] = best_s
            return True

        order_zones = (
            ["FAST", "MEDIUM", "SLOW"]
            if lab == "FAST"
            else ["MEDIUM", "FAST", "SLOW"]
            if lab == "MEDIUM"
            else ["SLOW", "MEDIUM", "FAST"]
        )
        # 1. Tumpukan bersih (kosong atau semua kontainer di bawahnya keluar >= est)
        for z in order_zones:
            clean_best = None
            clean_key = None
            for s in zone_slices[z]:
                if s == exclude_stack or len(stacks[s]) >= max_tiers:
                    continue
                st = stacks[s]
                if not st:
                    key = (0, 0.0, s)
                else:
                    min_under = min(c[1] for c in st)
                    if min_under >= est:
                        key = (len(st), min_under - est, s)
                    else:
                        continue
                if clean_key is None or key < clean_key:
                    clean_key = key
                    clean_best = s
            if clean_best is not None:
                stacks[clean_best].append((cid_idx, est, lab))
                loc[cid_idx] = clean_best
                return True

        # 2. Fallback: minimalkan jumlah kontainer terblokir, lalu pilih min_under paling lambat
        fb_best = None
        fb_key = None
        for z in order_zones:
            for s in zone_slices[z]:
                if s == exclude_stack or len(stacks[s]) >= max_tiers:
                    continue
                st = stacks[s]
                viol = sum(1 for c in st if c[1] < est)
                min_under = min(c[1] for c in st) if st else 1e18
                key = (viol, -min_under, len(st), s)
                if fb_key is None or key < fb_key:
                    fb_key = key
                    fb_best = s
        if fb_best is not None:
            stacks[fb_best].append((cid_idx, est, lab))
            loc[cid_idx] = fb_best
            return True
        return False

    rehandles = 0
    unassigned = 0
    peak_occ = cur_occ = 0
    for _, ev_type, cid_idx in events:
        if ev_type == 1:
            if place_item(cid_idx):
                cur_occ += 1
                if cur_occ > peak_occ:
                    peak_occ = cur_occ
            else:
                unassigned += 1
        else:
            if cid_idx not in loc:
                continue
            s_idx = loc.pop(cid_idx)
            st = stacks[s_idx]
            pos = next(k for k, c in enumerate(st) if c[0] == cid_idx)
            above = st[pos + 1 :]
            stacks[s_idx] = st[:pos]
            cur_occ -= 1
            for blk in reversed(above):
                rehandles += 1
                del loc[blk[0]]
                place_item(blk[0], exclude_stack=s_idx)

    return rehandles, unassigned, peak_occ / (total_ground_slots * max_tiers)


def summarize(strategy: str, n: int, moves_list: list[int], unassigned_list: list[int], base_mean: float, phys_mean: float) -> dict:
    mean_m = float(np.mean(moves_list))
    std_m = float(np.std(moves_list, ddof=1)) if len(moves_list) > 1 else 0.0
    red_vs_static = round((1.0 - mean_m / max(base_mean, 1e-6)) * 100.0, 2)
    red_vs_phys = round((1.0 - mean_m / max(phys_mean, 1e-6)) * 100.0, 2)
    return {
        "strategy": strategy,
        "containers": int(n),
        "rehandling_moves": round(mean_m, 1),
        "rehandling_moves_std": round(std_m, 1),
        "rehandling_per_container": round(mean_m / max(n, 1), 3),
        "unassigned": int(round(float(np.mean(unassigned_list)))),
        "reduction_vs_static_pct": red_vs_static,
        "reduction_vs_kproto_phys_pct": red_vs_phys,
        "per_window_moves": [int(x) for x in moves_list],
    }


def main() -> None:
    quant_art = joblib.load(ARTIFACTS / "quantile_pre_arrival_strict.joblib")
    kproto_asset = joblib.load(ARTIFACTS / "kproto.pkl")
    thresholds = derive_thresholds()

    raw = pd.read_parquet(ML_ROOT / "data" / "processed" / "cases_wide.parquet")
    raw["exit_ts"] = pd.to_datetime(raw["ts_unstack_to_truck"], errors="coerce")
    raw["stack_ts"] = pd.to_datetime(raw["ts_stack"], errors="coerce")

    df = clock_features(load_cases(start=REGIME_END))
    df = df.merge(raw[["case_id", "exit_ts", "stack_ts"]], on="case_id", how="left")
    df["shipping_line_norm"], _ = normalize_shipping_lines(
        df["shipping_line"], kproto_asset["top_shipping_lines"]
    )
    valid = df.dropna(subset=["exit_ts", "stack_ts"]).copy()
    valid = valid[valid["exit_ts"] > valid["stack_ts"]].sort_values("stack_ts").reset_index(drop=True)

    print("Melatih baseline K-Prototypes fisik (tanpa dwell) untuk pembanding ablation...")
    phys_model = fit_physical_only_kproto(valid)
    full_phys_ids = predict_phys_vectorized(phys_model, valid)
    ablation_a_rho = round(float(spearmanr(full_phys_ids, valid[TARGET].to_numpy()).statistic), 4)
    print(f"Spearman(K-Prototypes fisik saja vs dwell aktual) = {ablation_a_rho:.4f}")
    op_map = {0: "FAST", 1: "MEDIUM", 2: "SLOW"}

    # Sinkronkan juga spearman_vs_actual_dwell Ablation A di kproto_report.json
    kp_rep_path = ARTIFACTS / "kproto_report.json"
    if kp_rep_path.exists():
        kp_rep = json.loads(kp_rep_path.read_text(encoding="utf-8"))
        if "ablation" in kp_rep and "without_predicted_dwell" in kp_rep["ablation"]:
            kp_rep["ablation"]["without_predicted_dwell"]["spearman_vs_actual_dwell"] = ablation_a_rho
            kp_rep_path.write_text(json.dumps(kp_rep, indent=2), encoding="utf-8")

    results = []
    for n, target_peak_yor in SCENARIOS:
        moves: dict[str, list[int]] = {
            k: [] for k in ("static_manifest", "kproto_physical_only", "kproto_with_dwell", "quantile_triage_lgb", "oracle_upper_bound")
        }
        unassigned: dict[str, list[int]] = {k: [] for k in moves}
        yors: list[float] = []
        slots_list: list[int] = []

        for w in WINDOWS:
            sub = valid.iloc[w : w + n].reset_index(drop=True)
            mc = max_concurrent(sub)
            slots = max(20, int(round(mc / (TIERS * target_peak_yor))))
            slots_list.append(slots)

            q = predict_quantiles(sub, quant_art)
            cat_s = np.column_stack([
                sub["shipping_line_norm"].astype(str).to_numpy(),
                sub["job_del_doctype"].astype(str).to_numpy(),
            ])

            # 1. Manual static (blind)
            r_m, u_m, yor = run_des(sub, "static_manifest", np.zeros(n), ["MEDIUM"] * n, slots)
            yors.append(yor)
            moves["static_manifest"].append(r_m)
            unassigned["static_manifest"].append(u_m)

            # 2. K-Prototypes physical only
            phys_ids = predict_phys_vectorized(phys_model, sub)
            phys_lab = [op_map[int(c)] for c in phys_ids]
            phys_est = np.array([phys_model["medians"][int(c)] for c in phys_ids], dtype="float64")
            r_p, u_p, _ = run_des(sub, "kproto_physical_only", phys_est, phys_lab, slots)
            moves["kproto_physical_only"].append(r_p)
            unassigned["kproto_physical_only"].append(u_p)

            # 3. K-Prototypes + predicted dwell (Dock-Sense)
            num_dw = np.column_stack([
                q["q50"],
                np.nan_to_num(sub["gross_ton"].astype("float64").to_numpy(), nan=20.0),
                np.nan_to_num(sub["ctr_size"].astype("float64").to_numpy(), nan=20.0),
                np.nan_to_num(sub["lead_baplie_atb_h"].astype("float64").to_numpy(), nan=22.0),
            ])
            kp_ids, _, _, _ = predict_kproto_vectorized(kproto_asset, num_dw, cat_s)
            kp_lab = [kproto_asset["operational_labels"][int(c)] for c in kp_ids]
            r_k, u_k, _ = run_des(sub, "kproto_with_dwell", q["q50"], kp_lab, slots)
            moves["kproto_with_dwell"].append(r_k)
            unassigned["kproto_with_dwell"].append(u_k)

            # 4. Quantile Triage LightGBM
            tri = classify(q["q25"], q["q50"], q["q75"], q["q90"], thresholds)
            tri_lab = [t.label for t in tri]
            r_t, u_t, _ = run_des(sub, "quantile_triage_lgb", q["q50"], tri_lab, slots)
            moves["quantile_triage_lgb"].append(r_t)
            unassigned["quantile_triage_lgb"].append(u_t)

            # 5. Oracle upper bound (true exit_ts)
            true_dw = ((sub["exit_ts"] - sub["stack_ts"]).dt.total_seconds() / 3600.0).to_numpy()
            q33, q66 = np.quantile(true_dw, [0.33, 0.66])
            or_lab = ["FAST" if d <= q33 else "SLOW" if d >= q66 else "MEDIUM" for d in true_dw]
            r_o, u_o, _ = run_des(sub, "oracle_upper_bound", true_dw, or_lab, slots)
            moves["oracle_upper_bound"].append(r_o)
            unassigned["oracle_upper_bound"].append(u_o)

        base_mean = float(np.mean(moves["static_manifest"]))
        phys_mean = float(np.mean(moves["kproto_physical_only"]))
        row = {
            "n_containers": n,
            "windows_count": len(WINDOWS),
            "peak_yor_pct": round(float(np.mean(yors)) * 100, 1),
            "avg_ground_slots": int(round(float(np.mean(slots_list)))),
            "static_manifest": summarize("static_manifest", n, moves["static_manifest"], unassigned["static_manifest"], base_mean, phys_mean),
            "kproto_physical_only": summarize("kproto_physical_only", n, moves["kproto_physical_only"], unassigned["kproto_physical_only"], base_mean, phys_mean),
            "kproto_with_dwell": summarize("kproto_with_dwell", n, moves["kproto_with_dwell"], unassigned["kproto_with_dwell"], base_mean, phys_mean),
            "quantile_triage_lgb": summarize("quantile_triage_lgb", n, moves["quantile_triage_lgb"], unassigned["quantile_triage_lgb"], base_mean, phys_mean),
            "oracle_upper_bound": summarize("oracle_upper_bound", n, moves["oracle_upper_bound"], unassigned["oracle_upper_bound"], base_mean, phys_mean),
        }
        results.append(row)
        print(
            f"\n[n={n:,} | Peak YOR {row['peak_yor_pct']}% | {len(WINDOWS)} jendela] "
            f"Manual={row['static_manifest']['rehandling_moves']:.1f}±{row['static_manifest']['rehandling_moves_std']:.1f} | "
            f"KP-Fisik={row['kproto_physical_only']['rehandling_moves']:.1f} ({row['kproto_physical_only']['reduction_vs_static_pct']:+.1f}%) | "
            f"KP+Dwell={row['kproto_with_dwell']['rehandling_moves']:.1f} ({row['kproto_with_dwell']['reduction_vs_static_pct']:+.1f}%) | "
            f"Triage={row['quantile_triage_lgb']['rehandling_moves']:.1f} ({row['quantile_triage_lgb']['reduction_vs_static_pct']:+.1f}%) | "
            f"Oracle={row['oracle_upper_bound']['rehandling_moves']:.1f} ({row['oracle_upper_bound']['reduction_vs_static_pct']:+.1f}%)"
        )

    out = {
        "generated_at": pd.Timestamp.now().isoformat(),
        "simulation_type": "discrete_event_capacity_matched",
        "windows_count": len(WINDOWS),
        "tiers": TIERS,
        "blocks_count": 10,
        "ablation_a_spearman_vs_actual_dwell": ablation_a_rho,
        "method_note": (
            "Simulasi kejadian diskrit (DES) pada 5 jendela kontigu berkapasitas identik (puncak YOR 75%/80%/85%, 4 tier): "
            "kedatangan aktual (STACK) dan keberangkatan aktual (UNSTACK_TO_TRUCK) dengan relokasi fisik setiap kontainer "
            "penghalang di atas target (Caserta et al., 2012)."
        ),
        "scenarios": results,
    }
    out_path = ARTIFACTS / "benchmark_rehandling.json"
    out_path.write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(f"\nSaved -> {out_path}")


if __name__ == "__main__":
    main()
