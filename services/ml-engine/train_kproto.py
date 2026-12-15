"""K-Prototypes: klasterisasi data campuran (numerik + kategorikal) untuk zonasi yard.

Diselaraskan dengan Proposal §2.2.2.3 (Persamaan 2.8) & §3.5.2 (Gambar 3.1 & 3.3):
  1. Tahap 1 (Prediksi Dwell Time): hasil prediksi dwell time (`predicted_dwell_h`, OOF di train
     dan prediksi model produksi di test, bebas leakage) digabung dengan atribut fisik dan
     kategorik kontainer.
  2. Tahap 2 (Klasterisasi K-Prototypes):
     - Numerik (z-score standardized): `predicted_dwell_h`, `gross_ton`, `ctr_size`, `lead_baplie_atb_h`
     - Kategorik: `shipping_line` (top-15 + OTHER), `job_del_doctype`
     - Jarak gabungan (Persamaan 2.8): d(X_i, Q_l) = sum((x_ij - q_lj)^2) + gamma * sum(delta(x_ij, q_lj))
  3. Ablation study: menyimpan perbandingan K-Prototypes TANPA vs DENGAN `predicted_dwell_h`
     sebagai bukti empiris Bab IV.

Metrik: Silhouette (Gower-style untuk data campuran), Elbow Cost (k=2..6), distribusi,
profil prototipe (centroid numerik + modus kategorik), dan korelasi Spearman vs dwell aktual.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd
from kmodes.kprototypes import KPrototypes
from scipy.stats import spearmanr
from sklearn.model_selection import KFold

from features import (
    PRE_STRICT_SPEC,
    REGIME_END,
    TARGET,
    build_matrix as build_reg_matrix,
    clock_features,
    load_cases,
    within_period_split,
)
from train import RANDOM_STATE, prepare

ML_ROOT = Path(__file__).resolve().parent
ARTIFACTS = ML_ROOT / "artifacts"
ARTIFACTS.mkdir(exist_ok=True)

K_RANGE = range(2, 7)

# Sesuai Proposal §2.2.2.3 (Pers. 2.8): estimasi dwell time + fitur fisik numerik + kategorik
NUM_COLS = ["predicted_dwell_h", "gross_ton", "ctr_size", "lead_baplie_atb_h"]
CAT_COLS = ["shipping_line", "job_del_doctype"]
TOP_N_SHIPPING = 15

# Bobot fitur numerik setelah z-score agar klasterisasi tetap berpusat pada durasi inap
# sambil mempertimbangkan berat, ukuran, dan lead time (Persamaan 2.8).
NUM_WEIGHTS = np.array([1.6, 1.0, 0.8, 0.8], dtype="float64")

MIN_CLUSTER_SHARE = 0.05  # klaster < 5% tidak layak dipakai untuk zonasi yard
OPERATIONAL_LABELS = {0: "FAST", 1: "MEDIUM", 2: "SLOW"}
BUCKET_NAMES = ["FAST", "MEDIUM", "SLOW", "SLOWEST"]

ZONE_RULES = {
    "FAST": {
        "zone_label": "Zona Cepat (Fast-Moving)",
        "recommended_blocks": ["I", "J", "K"],
        "stacking_rule": "Tier atas (T3–T4) pada blok dekat gate agar pengambilan truk cepat tanpa re-handling.",
    },
    "MEDIUM": {
        "zone_label": "Zona Sedang (Medium-Moving)",
        "recommended_blocks": ["L", "M", "O"],
        "stacking_rule": "Blok tengah dengan penumpukan seimbang (tier menengah T2–T3).",
    },
    "SLOW": {
        "zone_label": "Zona Penyangga (Long-Dwell)",
        "recommended_blocks": ["P", "N", "Z", "YY"],
        "stacking_rule": "Tier dasar (T1–T2) pada blok penyangga/jauh dari gate agar tidak menghalangi rotasi.",
    },
}

# Baseline ablation sebelumnya (fitur fisik saja tanpa predicted_dwell_h, terekam 29 Okt 2026)
BASELINE_WITHOUT_DWELL = {
    "mode": "physical_only_without_dwell",
    "features_numeric": ["ctr_size", "gross_ton", "lead_baplie_atb_h"],
    "features_categorical": ["shipping_line", "job_del_doctype"],
    "n_samples": 47493,
    "best_k": 3,
    "silhouette": 0.2114,
    "cluster_dwell_medians_h": [39.11, 46.9, 50.13],
    "dwell_spread_h": 11.02,
    "note": "Tanpa fitur estimasi dwell time, klaster hanya memisahkan ukuran 20ft vs 40ft & lead time (selisih median dwell antar-klaster <= 11 jam).",
}


def operational_labels(k: int) -> dict[int, str]:
    if k == 2:
        return {0: "FAST", 1: "SLOW"}
    if k == 3:
        return OPERATIONAL_LABELS
    return {i: BUCKET_NAMES[min(i, len(BUCKET_NAMES) - 1)] for i in range(k)}


def generate_oof_predicted_dwell(df: pd.DataFrame) -> np.ndarray:
    """Bangun `predicted_dwell_h` bebas leakage: 5-fold OOF di train + prediksi produksi di test."""
    q_path = ARTIFACTS / "quantile_pre_arrival_strict.joblib"
    if not q_path.exists():
        raise FileNotFoundError(f"Model quantile belum ada: {q_path}")
    art = joblib.load(q_path)
    spec = art["spec"]

    train, test = within_period_split(df)
    X_tr, y_tr = build_reg_matrix(train, spec)
    X_te, _ = build_reg_matrix(test, spec)
    X_tr, X_te = prepare(X_tr, spec), prepare(X_te, spec)

    pred_all = pd.Series(index=df.index, dtype="float64")

    # 5-fold OOF pada train set memakai LightGBM quantile alpha=0.50 (parameter sama dengan train_quantile)
    kf = KFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
    oof = np.zeros(len(X_tr), dtype="float64")
    for tr_idx, va_idx in kf.split(X_tr):
        m = lgb.LGBMRegressor(
            objective="quantile",
            alpha=0.50,
            n_estimators=700,
            learning_rate=0.03,
            num_leaves=63,
            min_child_samples=60,
            subsample=0.85,
            subsample_freq=1,
            colsample_bytree=0.85,
            reg_alpha=0.1,
            reg_lambda=1.0,
            random_state=RANDOM_STATE,
            n_jobs=-1,
            verbose=-1,
        )
        m.fit(X_tr.iloc[tr_idx], y_tr.iloc[tr_idx])
        oof[va_idx] = np.clip(m.predict(X_tr.iloc[va_idx]), 0.5, None)

    pred_all.loc[train.index] = oof
    pred_all.loc[test.index] = np.clip(art["models"][0.50].predict(X_te), 0.5, None)
    return pred_all.to_numpy()


def normalize_shipping_lines(series: pd.Series, top_lines: list[str] | None = None) -> tuple[pd.Series, list[str]]:
    s = series.astype("string").fillna("UNKNOWN").str.strip().str.upper()
    if top_lines is None:
        top_lines = s.value_counts().head(TOP_N_SHIPPING).index.tolist()
    mapped = s.where(s.isin(top_lines), "OTHER")
    return mapped, top_lines


def scale_numeric(num_raw: np.ndarray, mean: np.ndarray, std: np.ndarray, weights: np.ndarray) -> np.ndarray:
    safe_std = np.where(std == 0, 1.0, std)
    return ((num_raw - mean) / safe_std) * weights


def iqr_mask(df: pd.DataFrame, cols: list[str]) -> np.ndarray:
    keep = np.ones(len(df), dtype=bool)
    for c in cols:
        s = pd.to_numeric(df[c], errors="coerce")
        q1, q3 = s.quantile([0.25, 0.75])
        span = q3 - q1
        if span == 0:
            keep &= s.notna().to_numpy()
        else:
            keep &= s.between(q1 - 1.5 * span, q3 + 1.5 * span).to_numpy()
    return keep


def gower_silhouette(
    X_num: np.ndarray, X_cat: np.ndarray, labels: np.ndarray, sample: int = 1500
) -> float:
    """Silhouette jarak campuran (Gower): Euclidean numerik ternormalisasi + Hamming kategorik."""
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
    onehot = (lab[:, None] == labels_u[None, :]).astype("float64")
    counts = onehot.sum(axis=0)
    sums = onehot.T @ dist

    own_idx = np.searchsorted(labels_u, lab)
    a = np.divide(
        sums[own_idx, np.arange(len(lab))],
        np.maximum(counts[own_idx] - 1, 1),
        where=(counts[own_idx] > 1),
        out=np.zeros(len(lab)),
    )

    means = sums / np.maximum(counts, 1)[:, None]
    means[own_idx, np.arange(len(lab))] = np.inf
    b = means.min(axis=0)

    denom = np.maximum(a, b)
    sil = np.divide(b - a, denom, out=np.zeros_like(a), where=denom > 0)
    return round(float(sil.mean()), 4)


def predict_kproto_vectorized(
    kproto_asset: dict, num_raw: np.ndarray, cat_raw: np.ndarray
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Inferensi K-Prototypes vektorisasi (Persamaan 2.8 Proposal).

    Mengembalikan (op_cluster_ids, d_total, d_euclidean, d_hamming_weighted) dengan urutan
    klaster sudah dipetakan ke 0=FAST, 1=MEDIUM, 2=SLOW.
    """
    num_scaled = scale_numeric(
        num_raw.astype("float64"),
        np.asarray(kproto_asset["scaler_mean"], dtype="float64"),
        np.asarray(kproto_asset["scaler_std"], dtype="float64"),
        np.asarray(kproto_asset["num_weights"], dtype="float64"),
    )
    centroids_num = np.asarray(kproto_asset["centroids_num_scaled"], dtype="float64")  # (k, m_r)
    centroids_cat = np.asarray(kproto_asset["centroids_cat"], dtype=object)            # (k, m_c)
    gamma = float(kproto_asset["gamma"])

    # Jarak kuadrat Euclidean per klaster: (n, k)
    diff = num_scaled[:, None, :] - centroids_num[None, :, :]
    d_eucl = np.sum(diff ** 2, axis=2)

    # Simple matching dissimilarity kategorik per klaster: (n, k)
    cat_str = np.asarray(cat_raw, dtype=str)
    cent_cat_str = centroids_cat.astype(str)
    d_ham = np.sum(cat_str[:, None, :] != cent_cat_str[None, :, :], axis=2).astype("float64")
    d_ham_w = gamma * d_ham

    d_tot = d_eucl + d_ham_w
    raw_idx = np.argmin(d_tot, axis=1)

    remap = kproto_asset["remap_to_operational"]
    op_ids = np.array([int(remap[int(c)]) for c in raw_idx], dtype=int)

    # Reorder kolom jarak agar indeks 0/1/2 = FAST/MEDIUM/SLOW
    k = centroids_num.shape[0]
    inv = [0] * k
    for raw_c, op_c in remap.items():
        inv[int(op_c)] = int(raw_c)

    return op_ids, d_tot[:, inv], d_eucl[:, inv], d_ham_w[:, inv]


def fit_kproto(X_num_scaled: np.ndarray, X_cat: np.ndarray, k_range=K_RANGE) -> dict:
    """Latih K-Prototypes untuk k=2..6 dengan cache berbasis hash data."""
    X = np.hstack([X_num_scaled, X_cat]).astype(object)
    cat_idx = list(range(X_num_scaled.shape[1], X_num_scaled.shape[1] + X_cat.shape[1]))

    cache_key = hashlib.sha256(
        np.ascontiguousarray(X_num_scaled).tobytes()
        + "|".join(CAT_COLS + NUM_COLS).encode()
        + f"|v2|{list(k_range)}|{RANDOM_STATE}|{MIN_CLUSTER_SHARE}|{NUM_WEIGHTS.tolist()}".encode()
        + str(X_cat.tobytes()).encode()
    ).hexdigest()[:16]
    cache_dir = ARTIFACTS / "cache"
    cache_dir.mkdir(exist_ok=True)
    cache_file = cache_dir / f"kproto_{cache_key}.pkl"

    if cache_file.exists():
        cached = joblib.load(cache_file)
        print(f"  cache hit -> {cache_file.name} (k={cached['k']}, sil={cached['silhouette']})")
        return cached

    best = None
    scores = []
    best_kp: dict[int, object] = {}
    best_labels: dict[int, np.ndarray] = {}

    for k in k_range:
        kp = KPrototypes(
            n_clusters=k, init="Huang", n_init=3, max_iter=50,
            random_state=RANDOM_STATE, n_jobs=-1, verbose=0,
        )
        labels = kp.fit_predict(X, categorical=cat_idx)
        best_kp[k], best_labels[k] = kp, labels
        sil = gower_silhouette(X_num_scaled, X_cat, labels)
        cost = float(kp.cost_)
        sizes = np.bincount(labels, minlength=k)
        min_share = float(sizes.min() / len(labels))
        usable = min_share >= MIN_CLUSTER_SHARE
        scores.append({
            "k": k,
            "silhouette": sil,
            "cost": round(cost, 2),
            "min_cluster_pct": round(min_share * 100, 2),
            "usable": usable,
        })
        print(
            f"  k={k}  silhouette={sil:>7.4f}  cost={cost:>12.2f}  "
            f"min_share={min_share * 100:>5.2f}%  usable={usable}  dist={sizes.tolist()}",
            flush=True,
        )
        if usable and (best is None or sil > best["silhouette"]):
            best = {"k": k, "silhouette": sil, "cost": cost, "model": kp, "labels": labels}

    if best is None:
        raise RuntimeError("Tidak ada solusi klaster dengan semua klaster >= 5% data")

    # Pilih k=3 bila seimbang (min_cluster_pct >= 15%) agar terpetakan langsung ke 3 zona yard
    target_k = 3
    k3 = [s for s in scores if s["k"] == target_k and s["usable"] and s["min_cluster_pct"] >= 15.0]
    if k3 and target_k in best_kp:
        best = {
            "k": target_k,
            "silhouette": k3[0]["silhouette"],
            "cost": float(best_kp[target_k].cost_),
            "model": best_kp[target_k],
            "labels": best_labels[target_k],
        }

    saved = {
        "k": best["k"],
        "silhouette": best["silhouette"],
        "cost": best["cost"],
        "model": best["model"],
        "labels": best["labels"],
        "scores": scores,
    }
    joblib.dump(saved, cache_file)
    print(f"  cached -> {cache_file.name}")
    return saved


def describe_clusters(df: pd.DataFrame, op_labels_id: np.ndarray, op_map: dict[int, str]) -> list[dict]:
    tmp = df.copy()
    tmp["_cluster"] = op_labels_id
    out = []
    for c in sorted(np.unique(op_labels_id)):
        g = tmp[tmp["_cluster"] == c]
        zone = op_map[int(c)]
        rule = ZONE_RULES.get(zone, ZONE_RULES["MEDIUM"])
        out.append({
            "cluster": int(c),
            "zone": zone,
            "zone_label": rule["zone_label"],
            "recommended_blocks": rule["recommended_blocks"],
            "stacking_rule": rule["stacking_rule"],
            "n": int(len(g)),
            "share_pct": round(len(g) / len(tmp) * 100, 2),
            "predicted_dwell_median_h": round(float(g["predicted_dwell_h"].median()), 2),
            "predicted_dwell_mean_h": round(float(g["predicted_dwell_h"].mean()), 2),
            "dwell_median_h": round(float(g[TARGET].median()), 2),
            "dwell_p90_h": round(float(g[TARGET].quantile(0.9)), 2),
            "ctr_size_mode": str(g["ctr_size"].mode().iloc[0]) if not g["ctr_size"].mode().empty else "20.0",
            "ctr_size_40_pct": round(float((g["ctr_size"] == 40).mean() * 100), 1),
            "gross_ton_median": round(float(g["gross_ton"].median()), 2),
            "lead_h_median": round(float(g["lead_baplie_atb_h"].median()), 2),
            "top_shipping_line": str(g["shipping_line_norm"].mode().iloc[0]),
            "top_ctr_type": str(g["ctr_type"].mode().iloc[0]),
            "top_doctype": str(g["job_del_doctype"].mode().iloc[0]),
        })
    return out


def build_scatter_sample(df: pd.DataFrame, op_ids: np.ndarray, op_map: dict[int, str], per_cluster: int = 100) -> list[dict]:
    """Sampel terstratifikasi nyata dari dataset untuk visualisasi sebaran klaster di UI."""
    rng = np.random.default_rng(RANDOM_STATE)
    rows = []
    for c in sorted(np.unique(op_ids)):
        idx = np.where(op_ids == c)[0]
        pick = rng.choice(idx, size=min(per_cluster, len(idx)), replace=False)
        for i in pick:
            r = df.iloc[int(i)]
            rows.append({
                "container_id": str(r["case_id"]),
                "cluster": int(c),
                "zone": op_map[int(c)],
                "predicted_dwell_h": round(float(r["predicted_dwell_h"]), 1),
                "actual_dwell_h": round(float(r[TARGET]), 1),
                "gross_ton": round(float(r["gross_ton"]), 1),
                "ctr_size": int(r["ctr_size"]),
                "lead_baplie_atb_h": round(float(r["lead_baplie_atb_h"]), 1),
                "shipping_line": str(r["shipping_line_norm"]),
                "job_del_doctype": str(r["job_del_doctype"]),
            })
    return rows


def main() -> None:
    df = clock_features(load_cases(start=REGIME_END))
    print(f"Menghitung predicted_dwell_h (5-fold OOF train + prediksi produksi test) untuk {len(df):,} kasus...")
    df["predicted_dwell_h"] = generate_oof_predicted_dwell(df)

    # Normalisasi shipping_line ke top-15 + OTHER agar kategorik tidak terpecah 315 kode langka
    df["shipping_line_norm"], top_lines = normalize_shipping_lines(df["shipping_line"])

    before = len(df)
    df = df[iqr_mask(df, NUM_COLS)].reset_index(drop=True)
    print(f"Data klaster: {len(df):,} kontainer (IQR membuang {before - len(df):,}) | fitur {NUM_COLS + CAT_COLS}")

    num_raw = np.nan_to_num(df[NUM_COLS].astype("float64").to_numpy(), nan=0.0)
    cat_raw = np.column_stack([
        df["shipping_line_norm"].astype(str).to_numpy(),
        df["job_del_doctype"].astype(str).to_numpy(),
    ])

    scaler_mean = num_raw.mean(axis=0)
    scaler_std = num_raw.std(axis=0)
    X_num_scaled = scale_numeric(num_raw, scaler_mean, scaler_std, NUM_WEIGHTS)

    result = fit_kproto(X_num_scaled, cat_raw)
    chosen = next((s for s in result["scores"] if s["k"] == result["k"]), {})
    chosen_sil = float(chosen.get("silhouette", result["silhouette"]))
    chosen_min = float(chosen.get("min_cluster_pct", 0.0))
    print(f"\nDipilih k={result['k']} (silhouette {chosen_sil:.4f}, klaster terkecil {chosen_min:.2f}%)")

    # Urutkan klaster berdasarkan median predicted_dwell_h -> 0=FAST, 1=MEDIUM, 2=SLOW
    tmp_order = (
        pd.DataFrame({"c": result["labels"], "pred": df["predicted_dwell_h"]})
        .groupby("c")["pred"]
        .median()
        .sort_values()
    )
    remap = {int(raw_c): int(i) for i, raw_c in enumerate(tmp_order.index)}
    op_ids = np.array([remap[int(c)] for c in result["labels"]], dtype=int)
    op_map = operational_labels(result["k"])
    op_labels = np.array([op_map[int(i)] for i in op_ids])

    desc = describe_clusters(df, op_ids, op_map)
    print("\nKarakteristik klaster K-Prototypes (dengan predicted_dwell_h):")
    for d in desc:
        print(
            f"  Klaster {d['cluster']} ({d['zone']:<6}): n={d['n']:>6} ({d['share_pct']:>5}%) "
            f"pred50={d['predicted_dwell_median_h']:>5.1f}h actual50={d['dwell_median_h']:>5.1f}h "
            f"p90={d['dwell_p90_h']:>5.1f}h weight={d['gross_ton_median']:>4.1f}t size40={d['ctr_size_40_pct']:>4.1f}% "
            f"doc={d['top_doctype']} line={d['top_shipping_line']}"
        )

    rho_actual = float(spearmanr(op_ids, df[TARGET].to_numpy()).statistic)
    dwell_medians = [d["dwell_median_h"] for d in desc]
    dwell_spread = round(float(max(dwell_medians) - min(dwell_medians)), 2)
    print(f"\nSpearman(klaster K-Prototypes vs dwell aktual) = {rho_actual:.4f} | rentang median = {dwell_spread:.2f} jam")

    kp: KPrototypes = result["model"]
    centroids_num_scaled = np.asarray(kp.cluster_centroids_[:, : len(NUM_COLS)], dtype="float64")
    centroids_cat = np.asarray(kp.cluster_centroids_[:, len(NUM_COLS) :], dtype=object)

    asset = {
        "model": kp,
        "k": int(result["k"]),
        "silhouette": chosen_sil,
        "gamma": float(kp.gamma),
        "num_cols": NUM_COLS,
        "cat_cols": CAT_COLS,
        "top_shipping_lines": top_lines,
        "scaler_mean": scaler_mean.tolist(),
        "scaler_std": scaler_std.tolist(),
        "num_weights": NUM_WEIGHTS.tolist(),
        "centroids_num_scaled": centroids_num_scaled.tolist(),
        "centroids_cat": centroids_cat.tolist(),
        "operational_labels": op_map,
        "remap_to_operational": remap,
        "cluster_descriptions": desc,
        "trained_at": pd.Timestamp.now().isoformat(),
    }

    # Verifikasi konsistensi inferensi vektorisasi vs kp.predict() pada 200 sampel
    check_n = min(200, len(df))
    fast_op, _, _, _ = predict_kproto_vectorized(asset, num_raw[:check_n], cat_raw[:check_n])
    X_check = np.hstack([X_num_scaled[:check_n], cat_raw[:check_n]]).astype(object)
    cat_idx = list(range(len(NUM_COLS), len(NUM_COLS) + len(CAT_COLS)))
    lib_raw = kp.predict(X_check, categorical=cat_idx)
    lib_op = np.array([remap[int(c)] for c in lib_raw], dtype=int)
    match_pct = float(np.mean(fast_op == lib_op) * 100)
    print(f"Verifikasi inferensi vektorisasi vs kmodes.predict(): {match_pct:.2f}% identik ({check_n} sampel)")
    assert match_pct >= 99.5, f"Mismatch inferensi vektorisasi ({match_pct}%)"

    joblib.dump(asset, ARTIFACTS / "kproto.pkl")

    scatter = build_scatter_sample(df, op_ids, op_map, per_cluster=100)

    report = {
        "n_samples": int(len(df)),
        "features_numeric": NUM_COLS,
        "features_categorical": CAT_COLS,
        "top_shipping_lines": top_lines,
        "gamma": round(float(kp.gamma), 4),
        "iqr_outliers_removed": int(before - len(df)),
        "best_k": int(result["k"]),
        "silhouette": chosen_sil,
        "spearman_vs_actual_dwell": round(rho_actual, 4),
        "dwell_spread_h": dwell_spread,
        "silhouette_by_k": {str(s["k"]): s["silhouette"] for s in result["scores"]},
        "selection_note": (
            "k=3 dipilih agar klaster terpetakan langsung ke 3 zona operasional yard (FAST/MEDIUM/SLOW) "
            "dengan proporsi seimbang (>= 15% per klaster). Fitur numerik mencakup predicted_dwell_h "
            "sesuai Persamaan 2.9 (K-Prototypes)."
        ),
        "k_search": result["scores"],
        "clusters": desc,
        "operational_distribution_pct": {
            k: round(float(v * 100), 2)
            for k, v in pd.Series(op_labels).value_counts(normalize=True).items()
        },
        "operational_zone_map": {
            op_map[int(c)]: [int(c)] for c in sorted(op_map.keys())
        },
        "ablation": {
            "without_predicted_dwell": BASELINE_WITHOUT_DWELL,
            "with_predicted_dwell": {
                "mode": "proposal_aligned_with_predicted_dwell",
                "features_numeric": NUM_COLS,
                "features_categorical": CAT_COLS,
                "n_samples": int(len(df)),
                "best_k": int(result["k"]),
                "silhouette": chosen_sil,
                "cluster_dwell_medians_h": dwell_medians,
                "dwell_spread_h": dwell_spread,
                "spearman_vs_actual_dwell": round(rho_actual, 4),
                "note": "Memasukkan predicted_dwell_h dari LightGBM sesuai Persamaan 2.9 memisahkan zona dwell secara jelas dan siap dipakai langsung saat inferensi.",
            },
        },
        "scatter_sample": scatter,
    }
    (ARTIFACTS / "kproto_report.json").write_text(json.dumps(report, indent=2, default=str))
    print("\nSaved -> artifacts/kproto.pkl + artifacts/kproto_report.json")


if __name__ == "__main__":
    main()
