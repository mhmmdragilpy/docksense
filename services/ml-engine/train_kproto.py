"""K-Prototypes: klasterisasi data campuran (numerik + kategorikal) untuk zonasi yard.

Dua mode klaster:
  1. OUTCOME  -> mempelajari pola dwell historis (ctr_type, line/gate, ukuran, berat).
                 Dipakai sebagai pembanding / bukti bahwa data memang berkelompok.
  2. ASSIGN   -> memetakan kontainer baru (yang hanya punya prediksi q50/q90) ke klaster
                 operasional FAST / MEDIUM / SLOW. Ini yang dipakai allocation.py.

Metrik: Silhouette (Gower-style untuk data campuran), distribusi, karakteristik centroid.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from kmodes.kprototypes import KPrototypes

from features import REGIME_END, TARGET, clock_features, load_cases

ML_ROOT = Path(__file__).resolve().parent
ARTIFACTS = ML_ROOT / "artifacts"
ARTIFACTS.mkdir(exist_ok=True)

RANDOM_STATE = 42
K_RANGE = range(2, 7)

# Setelah scope proposal membatasi ke DRY saja, `ctr_type` konstan (redundan).
# Diganti `shipping_line` agar tetap ada informasi kategorikal bermakna.
CAT_COLS = ["shipping_line", "job_del_doctype"]
NUM_COLS = ["ctr_size", "gross_ton", "lead_baplie_atb_h"]

MIN_CLUSTER_SHARE = 0.05  # klaster < 5% tidak layak dipakai untuk zonasi yard

# Klaster operasional dipakai allocator (jangan diubah tanpa update allocator).
OPERATIONAL_LABELS = {0: "FAST", 1: "MEDIUM", 2: "SLOW"}
BUCKET_NAMES = ["FAST", "MEDIUM", "SLOW", "SLOWEST"]

MAX_K = 6


def operational_labels(k: int) -> dict[int, str]:
    """Label opsional sebanding jumlah klaster: k=2, 3, atau 4+."""
    if k == 2:
        return {0: "FAST", 1: "SLOW"}
    if k == 3:
        return OPERATIONAL_LABELS
    return {i: BUCKET_NAMES[min(i, len(BUCKET_NAMES) - 1)] for i in range(k)}


def build_matrix(df: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    num = df[NUM_COLS].astype("float64").to_numpy()
    num = np.nan_to_num(num, nan=0.0)
    cat = df[CAT_COLS].astype(str).to_numpy()
    return num, cat


def iqr_mask(df: pd.DataFrame, cols: list[str]) -> np.ndarray:
    """Tukey IQR pada fitur numerik klaster (proposal §3.4).

    Tanpa ini, 307 kontainer dengan lead time 100-202 jam membentuk klaster
    degenerat sendiri sehingga klaster bermakna tidak terbentuk.
    """
    keep = np.ones(len(df), dtype=bool)
    for c in cols:
        s = pd.to_numeric(df[c], errors="coerce")
        q1, q3 = s.quantile([0.25, 0.75])
        span = q3 - q1
        keep &= s.between(q1 - 1.5 * span, q3 + 1.5 * span).to_numpy()
    return keep


def gower_silhouette(
    X_num: np.ndarray, X_cat: np.ndarray, labels: np.ndarray, sample: int = 1500
) -> float:
    """Silhouette jarak campuran (Gower): Euclidean numerik ternormalisasi + Hamming kategorik.

    Sampling 1500 baris (bukan O(n^2) penuh 47k) dan implementasi vektor-isasi penuh:
    biaya ~1.125 juta jarak, dihitung sekali per k (~0,3 detik) alih-alih loop Python
    per sampel yang membuat proses tampak hang.
    """
    rng = np.random.default_rng(RANDOM_STATE)
    n = len(labels)
    idx = rng.choice(n, size=min(sample, n), replace=False)
    num = X_num[idx].astype("float64")
    cat = X_cat[idx].astype(str)
    lab = labels[idx]

    span = np.ptp(X_num, axis=0)
    span[span == 0] = 1.0
    num = (num - X_num.min(axis=0)) / span

    d_num = np.sqrt(((num[:, None, :] - num[None, :, :]) ** 2).sum(axis=2))
    d_num /= d_num.max() or 1.0
    d_cat = (cat[:, None, :] != cat[None, :, :]).sum(axis=2) / cat.shape[1]
    dist = d_num + d_cat
    np.fill_diagonal(dist, 0.0)

    labels_u = np.unique(lab)
    onehot = (lab[:, None] == labels_u[None, :]).astype("float64")   # (m, k)
    counts = onehot.sum(axis=0)                                      # anggota per klaster (k,)
    sums = onehot.T @ dist                                           # (k, m) total jarak ke tiap klaster

    own_idx = np.searchsorted(labels_u, lab)
    a = np.divide(
        sums[own_idx, np.arange(len(lab))],
        np.maximum(counts[own_idx] - 1, 1),
        where=(counts[own_idx] > 1),
        out=np.zeros(len(lab)),
    )

    # b(i) = rata-rata jarak terkecil ke klaster LAIN
    means = sums / np.maximum(counts, 1)[:, None]                    # (k, m)
    means[own_idx, np.arange(len(lab))] = np.inf                     # abaikan klaster sendiri
    b = means.min(axis=0)

    denom = np.maximum(a, b)
    sil = np.divide(b - a, denom, out=np.zeros_like(a), where=denom > 0)
    return round(float(sil.mean()), 4)


def fit_kproto(df: pd.DataFrame, k_range=K_RANGE) -> dict:
    """Latih K-Prototypes untuk beberapa k. Hasil di-cache berdasarkan hash data & parameter."""
    X_num, X_cat = build_matrix(df)
    X = np.hstack([X_num, X_cat]).astype(object)
    cat_idx = list(range(len(NUM_COLS), len(NUM_COLS) + len(CAT_COLS)))

    cache_key = hashlib.sha256(
        np.ascontiguousarray(X_num).tobytes()
        + "|".join(CAT_COLS + NUM_COLS).encode()
        + f"|{list(k_range)}|{RANDOM_STATE}|{MIN_CLUSTER_SHARE}".encode()
        + str(X_cat.tobytes()).encode()
    ).hexdigest()[:16]
    cache_dir = ARTIFACTS / "cache"
    cache_dir.mkdir(exist_ok=True)
    cache_file = cache_dir / f"kproto_{cache_key}.pkl"

    if cache_file.exists():
        cached = joblib.load(cache_file)
        print(f"  cache hit -> {cache_file.name} (k={cached['k']}, sil={cached['silhouette']})")
        return {**cached, "X_num": X_num, "X_cat": X_cat}

    best = None
    scores = []
    best_kp: dict[int, object] = {}
    best_labels: dict[int, np.ndarray] = {}
    for k in k_range:
        kp = KPrototypes(
            n_clusters=k, init="Huang", n_init=5, max_iter=100,
            random_state=RANDOM_STATE, verbose=0,
        )
        labels = kp.fit_predict(X, categorical=cat_idx)
        best_kp[k], best_labels[k] = kp, labels
        sil = gower_silhouette(X_num, X_cat, labels)
        cost = float(kp.cost_)
        sizes = np.bincount(labels, minlength=k)
        min_share = float(sizes.min() / len(labels))
        usable = min_share >= MIN_CLUSTER_SHARE
        scores.append({"k": k, "silhouette": sil, "cost": round(cost, 2),
                       "min_cluster_pct": round(min_share * 100, 2), "usable": usable})
        print(f"  k={k}  silhouette={sil:>7.4f}  cost={cost:>12.2f}  "
              f"min_share={min_share * 100:>5.2f}%  usable={usable}  dist={sizes.tolist()}")
        if usable and (best is None or sil > best["silhouette"]):
            best = {"k": k, "silhouette": sil, "cost": cost, "model": kp, "labels": labels}

    if best is None:
        raise RuntimeError("Tidak ada solusi klaster dengan semua klaster >= 5% data")

    # Proposal menyebut tiga klaster (FAST/MEDIUM/SLOW). Bila k=3 tersedia dan
    # seimbang (semua klaster >= 15%), pilih k=3 agar operasional terpetakan
    # langsung ke tiga zona yard. Silhouette k=2 sendiri menangkap polaritas
    # ukuran 20ft vs 40ft, bukan gradasi dwell, sehingga kurang berguna untuk zonasi.
    target_k = 3
    k3 = [s for s in scores if s["k"] == target_k and s["usable"] and s["min_cluster_pct"] >= 15.0]
    if k3 and target_k in best_kp:
        best = {"k": target_k, "silhouette": k3[0]["silhouette"],
                "cost": float(best_kp[target_k].cost_),
                "model": best_kp[target_k], "labels": best_labels[target_k]}

    # Simpan ke cache (tanpa matriks fitur agar file kecil).
    joblib.dump(
        {k: v for k, v in best.items() if k in {"k", "silhouette", "cost", "model", "labels"}}
        | {"scores": scores},
        cache_file,
    )
    print(f"  cached -> {cache_file.name}")

    return {**best, "scores": scores, "X_num": X_num, "X_cat": X_cat}


def describe_clusters(df: pd.DataFrame, labels: np.ndarray) -> list[dict]:
    tmp = df.copy()
    tmp["_cluster"] = labels
    out = []
    for c, g in tmp.groupby("_cluster"):
        out.append({
            "cluster": int(c),
            "n": int(len(g)),
            "share_pct": round(len(g) / len(tmp) * 100, 2),
            "ctr_size_mode": str(g["ctr_size"].mode().iloc[0]) if not g["ctr_size"].mode().empty else None,
            "gross_ton_median": round(float(g["gross_ton"].median()), 2),
            "lead_h_median": round(float(g["lead_baplie_atb_h"].median()), 2),
            "top_ctr_type": g["ctr_type"].mode().iloc[0] if not g["ctr_type"].mode().empty else None,
            "top_doctype": g["job_del_doctype"].mode().iloc[0] if not g["job_del_doctype"].mode().empty else None,
            "dwell_median_h": round(float(g[TARGET].median()), 2),
            "dwell_p90_h": round(float(g[TARGET].quantile(0.9)), 2),
        })
    return out


def main() -> None:
    df = clock_features(load_cases(start=REGIME_END))
    before = len(df)
    df = df[iqr_mask(df, NUM_COLS)].reset_index(drop=True)
    print(f"Data klaster: {len(df):,} kontainer (IQR membuang {before - len(df):,}) "
          f"| fitur {NUM_COLS + CAT_COLS}")

    result = fit_kproto(df)
    print(f"\nBest k={result['k']} silhouette={result['silhouette']}")

    # Catatan penting: `best` TIDAK selalu k tertinggi silhouette (mis. k=2 = 0,40 sering
    # menang), jadi simpan hasil kubus yang benar-benar dipakai. Tanpa baris ini
    # kproto_report.json sempat menyebut silhouette k=2 padahal model & klaster = k=3.
    chosen = next((s for s in result["scores"] if s["k"] == result["k"]), {})
    chosen_sil = float(chosen.get("silhouette", result["silhouette"]))
    chosen_min = float(chosen.get("min_cluster_pct", 0.0))
    print(f"  -> model memakai k={result['k']} (silhouette {chosen_sil:.4f}, "
          f"klaster terkecil {chosen_min:.2f} %)")

    desc = describe_clusters(df, result["labels"])
    print("\nKarakteristik klaster:")
    for d in desc:
        print(f"  cluster {d['cluster']}: n={d['n']:>6} ({d['share_pct']:>5}%) "
              f"size={d['ctr_size_mode']} type={d['top_ctr_type']} "
              f"dwell50={d['dwell_median_h']:>6}h dwell90={d['dwell_p90_h']:>6}h")

    # Urutkan klaster berdasarkan dwell median -> label operasional FAST/MEDIUM/SLOW
    by_dwell = sorted(desc, key=lambda d: d["dwell_median_h"])
    remap = {d["cluster"]: i for i, d in enumerate(by_dwell)}
    relabeled = np.array([remap[c] for c in result["labels"]])
    op_map = operational_labels(result["k"])
    op_labels = np.array([op_map[int(i)] for i in relabeled])
    print(f"\nDistribusi operasional: "
          f"{ {k: round(float(v * 100), 2) for k, v in pd.Series(op_labels).value_counts(normalize=True).items()} }")
    idx_tab = pd.crosstab(pd.Series(op_labels, name="zona"), pd.Series(result["labels"], name="cluster"))
    print("Peta zona operasional -> klaster:")
    for zona, row in idx_tab.iterrows():
        members = [c for c in idx_tab.columns if row[c] > 0]
        print(f"  {zona:<7} <- klaster {members}")

    joblib.dump({
        "model": result["model"],
        "k": result["k"],
        "silhouette": chosen_sil,
        "num_cols": NUM_COLS,
        "cat_cols": CAT_COLS,
        "operational_labels": op_map,
        "remap_to_operational": remap,
        "cluster_descriptions": desc,
        "trained_at": pd.Timestamp.now().isoformat(),
    }, ARTIFACTS / "kproto.pkl")

    report = {
        "n_samples": int(len(df)),
        "features_numeric": NUM_COLS,
        "features_categorical": CAT_COLS,
        "iqr_outliers_removed": int(before - len(df)),
        "best_k": result["k"],
        "silhouette": chosen_sil,
        "silhouette_by_k": {s["k"]: s["silhouette"] for s in result["scores"]},
        "selection_note": "k dipilih: silhouette tertinggi, kecuali triplet k=3 seimbang "
                          "(semua klaster >= 15 % -> dipakai untuk zonasi FAST/MEDIUM/SLOW).",
        "k_search": result["scores"],
        "clusters": desc,
        "operational_distribution_pct": {
            k: round(float(v * 100), 2) for k, v in pd.Series(op_labels).value_counts(normalize=True).items()
        },
        "operational_zone_map": {
            str(zona): [int(c) for c in idx_tab.columns if idx_tab.loc[zona, c] > 0]
            for zona in idx_tab.index
        },
    }
    (ARTIFACTS / "kproto_report.json").write_text(json.dumps(report, indent=2, default=str))
    print("\nSaved -> artifacts/kproto.pkl + kproto_report.json")


if __name__ == "__main__":
    main()
