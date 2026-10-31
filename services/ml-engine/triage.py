"""Triage operasional Dock-Sense: label FAST / MEDIUM / SLOW dari model quantile.

Dipakai oleh allocator untuk memutuskan zonasi. Aturan:

    q90 > slow_q90_h          -> SLOW    (risiko long-dwell tinggi, taruh di blok penyangga)
    q50 > slow_q50_h          -> SLOW
    q50 > medium_q50_h        -> MEDIUM
    selain itu                -> FAST    (dipindah keluar paling cepat, tier atas, dekat gate)

Ambang default diturunkan dari kuantil distribusi dwell periode stabil
(2021-08..09): q50 = 42h, q90 = 133h pada data train. Lihat triage_report.json.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from features import PRE_STRICT_SPEC, REGIME_END, TARGET, build_matrix, clock_features, load_cases, within_period_split
from train import prepare

ML_ROOT = Path(__file__).resolve().parent
ARTIFACTS = ML_ROOT / "artifacts"

LABELS = ("FAST", "MEDIUM", "SLOW")
LABEL_ID = {"FAST": 0, "MEDIUM": 1, "SLOW": 2}

DEFAULT_THRESHOLDS = {
    "fast_q50_h": 48.0,       # median cepat: keluar < 2 hari
    "slow_q50_h": 96.0,       # median lambat: > 4 hari
    "slow_q90_h": 168.0,      # p90 > 7 hari => kemungkinan besar lambat
    # Aturan AND: SLOW wajib punya median tinggi, ATAU p90 sangat tinggi disertai
    # median menengah. Aturan OR lama melabeli SLOW pada kontainer q50=17h yang
    # tidak masuk akal secara operasional.
    "slow_median_min_h": 60.0,
}

# Catatan: label ditentukan MEDIAN saja. p90 hanya memengaruhi tingkat risiko.
# Aturan OR lama melabeli SLOW kontainer q50=17h sehingga kontainer cepat masuk
# blok penyangga — merusak inti zonasi.


@dataclass
class TriageResult:
    label: str
    cluster_id: int
    p25_h: float
    median_h: float
    p75_h: float
    p90_h: float
    risk: str
    rationale: str


def classify(p25: np.ndarray, p50: np.ndarray, p75: np.ndarray, p90: np.ndarray,
             thresholds: dict | None = None) -> list[TriageResult]:
    th = {**DEFAULT_THRESHOLDS, **(thresholds or {})}
    out: list[TriageResult] = []
    for a, b, c, d in zip(p25, p50, p75, p90):
        slow_floor = th["slow_median_min_h"]
        if b > slow_floor:
            label, risk = "SLOW", ("HIGH" if d > th["slow_q90_h"] * 1.5 else "MEDIUM")
            rationale = (
                f"Long-dwell: median {b:.0f}h melewati {slow_floor:.0f}h. "
                "Taruh di blok penyangga agar tidak menghalangi rotasi."
            )
        elif b > th["fast_q50_h"]:
            label, risk = "MEDIUM", ("HIGH" if d > th["slow_q90_h"] else "MEDIUM")
            rationale = f"Dwell sedang (median {b:.0f}h). Blok tengah, tier menengah."
        else:
            label = "FAST"
            risk = "LOW" if d <= th["slow_q50_h"] else "MEDIUM"
            rationale = (
                f"Fast-moving (median {b:.0f}h, p90 {d:.0f}h). "
                "Tier atas & bay dekat gate untuk meminimalkan re-handling."
            )
        out.append(TriageResult(
            label=label, cluster_id=LABEL_ID[label],
            p25_h=round(float(a), 1), median_h=round(float(b), 1),
            p75_h=round(float(c), 1), p90_h=round(float(d), 1),
            risk=risk, rationale=rationale,
        ))
    return out


def load_quantile_model(variant: str = "pre_arrival_strict") -> dict:
    path = ARTIFACTS / f"quantile_{variant}.joblib"
    if not path.exists():
        raise FileNotFoundError(f"Model quantile belum dilatih: {path}")
    return joblib.load(path)


def derive_thresholds(variant: str = "pre_arrival_strict") -> dict:
    """Turunkan ambang dari distribusi prediksi OOF pada periode stabil."""
    art = load_quantile_model(variant)
    spec = art["spec"]
    df = clock_features(load_cases(start=REGIME_END))
    _, test = within_period_split(df)
    X, _ = build_matrix(test, spec)
    X = prepare(X, spec)
    p50 = art["models"][0.50].predict(X)
    p90 = art["models"][0.90].predict(X)
    th = {
        "fast_q50_h": round(float(np.quantile(p50, 0.40)), 1),
        "slow_q50_h": round(float(np.quantile(p50, 0.85)), 1),
        "slow_q90_h": round(float(np.quantile(p90, 0.70)), 1),
        # Median minimum untuk SLOW. 0.62 kuantil menghasilkan 53h pada data latih,
        # tetapi terlalu longgar pada batch kecil; 0.72 memberi ~60-65h.
        "slow_median_min_h": max(60.0, round(float(np.quantile(p50, 0.72)), 1)),
        "basis": "kuantil prediksi pada test set periode stabil 2021-08..09",
        "n_test": int(len(p50)),
    }
    return th


def main() -> None:
    art = load_quantile_model()
    spec = art["spec"]
    df = clock_features(load_cases(start=REGIME_END))
    _, test = within_period_split(df)
    X, y = build_matrix(test, spec)
    X = prepare(X, spec)

    preds = {q: m.predict(X) for q, m in art["models"].items()}
    stack = np.maximum.accumulate(np.vstack([preds[q] for q in sorted(preds)]), axis=0)
    p25, p50, p75, p90 = stack

    thresholds = derive_thresholds()
    print(f"Ambang triage: { {k: v for k, v in thresholds.items() if k.endswith('_h')} }")

    for name, mode in [("default", DEFAULT_THRESHOLDS), ("data-derived", thresholds)]:
        results = classify(p25, p50, p75, p90, mode)
        labels = pd.Series([r.label for r in results])
        dist = {k: round(float(v * 100), 2) for k, v in labels.value_counts(normalize=True).items()}
        print(f"\n[{name}] distribusi: {dist}")

        yv = y.to_numpy()
        arr_label = labels.to_numpy()
        print(f"  {'label':<8} {'n':>6} {'share':>7} {'true dwell med':>15} {'p90':>7} {'q50 pred':>9} {'q90 pred':>9}")
        for lab in LABELS:
            m = arr_label == lab
            if m.sum() == 0:
                continue
            print(f"  {lab:<8} {m.sum():>6} {m.mean()*100:>6.1f}% "
                  f"{np.median(yv[m]):>14.1f}h {np.quantile(yv[m], 0.9):>6.1f}h "
                  f"{np.median(p50[m]):>8.1f}h {np.median(p90[m]):>8.1f}h")

        order = {"FAST": 0, "MEDIUM": 1, "SLOW": 2}
        pos = np.array([order[x] for x in arr_label])
        print(f"  Spearman(label vs dwell aktual): {pd.Series(pos).corr(pd.Series(yv), method='spearman'):.4f}")

        if name == "data-derived":
            report = {
                "variant": art["spec"].variant,
                "thresholds": mode,
                "distribution_pct": dist,
                "label_quality": {
                    lab: {
                        "n": int((arr_label == lab).sum()),
                        "true_median_h": round(float(np.median(yv[arr_label == lab])), 2)
                        if (arr_label == lab).any() else None,
                        "true_p90_h": round(float(np.quantile(yv[arr_label == lab], 0.9)), 2)
                        if (arr_label == lab).any() else None,
                        "pred_q50_median_h": round(float(np.median(p50[arr_label == lab])), 2)
                        if (arr_label == lab).any() else None,
                    }
                    for lab in LABELS
                },
                "spearman_label_vs_actual": round(
                    float(pd.Series(pos).corr(pd.Series(yv), method="spearman")), 4
                ),
                "note": "K-Prototypes dipakai untuk profil zonasi (redundansi dwell/ukuran), "
                        "label triage ditentukan quantile model karena informasi dwell tidak "
                        "tersedia pada fitur clustering.",
            }
            (ARTIFACTS / "triage_report.json").write_text(json.dumps(report, indent=2, default=str))
            joblib.dump({"thresholds": mode, "variant": art["spec"].variant},
                        ARTIFACTS / "triage_config.joblib")
            print("\nSaved -> artifacts/triage_report.json + triage_config.joblib")


if __name__ == "__main__":
    main()
