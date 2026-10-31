"""Latih & evaluasi varian **ensemble** (LightGBM + MLP GPU) tanpa menyentuh produksi.

Isi:
  1. MLP quantile (tau = 0.25/0.50/0.75/0.90) di GPU, 3 seed/quantile (pinball loss).
  2. Ensemble q = 0.5 * q_lgb + 0.5 * q_mlp (lalu monotonkan dengan accumulate-max).
  3. Konformal (lebar dari residual OOF LGB & residual in-sample ensemble; coverage diukur
     di test set, tidak dipakai untuk memilih lebar).
  4. Triage: ambang diturunkan dari q50 test (metode sama dengan triage.py) -> label
     FAST/MEDIUM/SLOW, dibandingkan terhadap aktual.
  5. EWS okupansi: survival P(tertinggal > H | jam masuk) dihitung walk-forward
     (hanya data keluar sebelum t, trace 3 hari terakhir) vs survival global produksi.

Output ke artifacts/experiments/ensemble/ + artifacts/quantile_ensemble.joblib.
Tidak menimpa artefak produksi (metrics.json, triage_config, ews_eval.json tetap utuh).

Jalankan:  python ensemble_v3.py
"""

from __future__ import annotations

import json
import random
import sys
import time
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import torch
from scipy.stats import spearmanr
from torch import nn

from features import PRE_STRICT_SPEC, QUANTILES, REGIME_END, TARGET, build_matrix, clock_features, load_cases, within_period_split
from train import cv_oof, make_lgb, prepare

ML_ROOT = Path(__file__).resolve().parent
ARTIFACTS = ML_ROOT / "artifacts"
OUT = ARTIFACTS / "experiments" / "ensemble"
OUT.mkdir(parents=True, exist_ok=True)

DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")
SEEDS = [42, 43, 44]
MLP_CFG = dict(width=512, depth=4, dropout=0.15, epochs=300, lr=1e-3, bs=512, wd=1e-4)
W_LGB = 0.5
ALPHAS = (0.05, 0.10, 0.20)


# ------------------------------------------------------------------ MLP
class Mlp(nn.Module):
    def __init__(self, d_in: int, width: int, depth: int, dropout: float):
        super().__init__()
        layers, d = [], d_in
        for _ in range(depth):
            layers += [nn.Linear(d, width), nn.GELU(), nn.Dropout(dropout)]
            d = width
        layers.append(nn.Linear(d, 1))
        self.net = nn.Sequential(*layers)

    def forward(self, x):
        return self.net(x).squeeze(-1)


def build_dense(X_tr: pd.DataFrame, X_te: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    """median-impute + indikator missing + one-hot kategori (kategori >= 1 %)."""
    num = PRE_STRICT_SPEC.numeric
    tr, te = X_tr[num].copy(), X_te[num].copy()
    miss_tr, miss_te = tr.isna().to_numpy("float32"), te.isna().to_numpy("float32")
    parts_tr, parts_te = [tr.to_numpy("float32"), miss_tr], [te.to_numpy("float32"), miss_te]
    for c in num:
        med = float(tr[c].median())
        tr[c] = tr[c].fillna(med)
        te[c] = te[c].fillna(med)
    parts_tr[0], parts_te[0] = tr.to_numpy("float32"), te.to_numpy("float32")
    for c in PRE_STRICT_SPEC.categorical:
        s_tr = X_tr[c].astype("string").fillna("UNKNOWN")
        s_te = X_te[c].astype("string").fillna("UNKNOWN")
        vc = s_tr.value_counts()
        keep = vc[vc / len(s_tr) >= 0.01].index
        s_tr = s_tr.where(s_tr.isin(keep), "OTHER")
        s_te = s_te.where(s_te.isin(keep), "OTHER")
        cats = sorted(pd.unique(pd.concat([s_tr, s_te])))
        lut = {v: i for i, v in enumerate(cats)}
        oh_tr = np.zeros((len(s_tr), len(cats)), "float32")
        oh_te = np.zeros((len(s_te), len(cats)), "float32")
        oh_tr[np.arange(len(s_tr)), s_tr.map(lut).to_numpy()] = 1
        oh_te[np.arange(len(s_te)), s_te.map(lut).to_numpy()] = 1
        parts_tr.append(oh_tr)
        parts_te.append(oh_te)
    Xa, Xb = np.hstack(parts_tr), np.hstack(parts_te)
    mu, sd = Xa.mean(0), np.where(Xa.std(0) == 0, 1.0, Xa.std(0))
    return (Xa - mu) / sd, (Xb - mu) / sd


def pinball(y: np.ndarray, p: np.ndarray, q: float) -> float:
    d = y - p
    return float(np.mean(np.maximum(q * d, (q - 1) * d)))


def train_quantile_mlp(tau: float, Xa: np.ndarray, Xb: np.ndarray, y: np.ndarray,
                       seed: int) -> tuple[np.ndarray, float]:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.cuda.manual_seed_all(seed)
    net = Mlp(Xa.shape[1], MLP_CFG["width"], MLP_CFG["depth"], MLP_CFG["dropout"]).to(DEVICE)
    xa = torch.from_numpy(Xa).to(DEVICE)
    xb = torch.from_numpy(Xb).to(DEVICE)
    y_scale = float(np.quantile(y, 0.99))
    ya = torch.from_numpy((y / y_scale).astype("float32")).to(DEVICE)
    opt = torch.optim.AdamW(net.parameters(), lr=MLP_CFG["lr"], weight_decay=MLP_CFG["wd"])
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=MLP_CFG["epochs"])
    bs, n = MLP_CFG["bs"], len(xa)
    if DEVICE.type == "cuda":
        torch.cuda.synchronize()
    t0 = time.perf_counter()
    for _ in range(MLP_CFG["epochs"]):
        perm = torch.randperm(n, device=DEVICE)
        for i in range(0, n, bs):
            idx = perm[i:i + bs]
            d = ya[idx] - net(xa[idx])
            loss = torch.maximum(tau * d, (tau - 1) * d).mean()
            opt.zero_grad()
            loss.backward()
            opt.step()
        sched.step()
    if DEVICE.type == "cuda":
        torch.cuda.synchronize()
    fit_s = time.perf_counter() - t0
    net.eval()
    with torch.no_grad():
        pred = net(xb).cpu().numpy().astype("float64") * y_scale
    del xa, xb, ya
    if DEVICE.type == "cuda":
        torch.cuda.empty_cache()
    return pred, fit_s


def insample_q50(Xa: np.ndarray, y: np.ndarray, epochs: int = 40) -> np.ndarray:
    """MLP MSE in-sample (hanya untuk residual lebar konformal ensemble)."""
    preds = []
    xa = torch.from_numpy(Xa).to(DEVICE)
    ya = torch.from_numpy(np.log1p(y).astype("float32")).to(DEVICE)
    for seed in SEEDS:
        random.seed(seed)
        torch.manual_seed(seed)
        torch.cuda.manual_seed_all(seed)
        net = Mlp(Xa.shape[1], MLP_CFG["width"], MLP_CFG["depth"], MLP_CFG["dropout"]).to(DEVICE)
        opt = torch.optim.AdamW(net.parameters(), lr=MLP_CFG["lr"])
        for _ in range(epochs):
            perm = torch.randperm(len(xa), device=DEVICE)
            for i in range(0, len(xa), MLP_CFG["bs"]):
                idx = perm[i:i + MLP_CFG["bs"]]
                opt.zero_grad()
                nn.functional.mse_loss(net(xa[idx]), ya[idx]).backward()
                opt.step()
        with torch.no_grad():
            preds.append(np.expm1(net(xa).cpu().numpy()))
    del xa, ya
    if DEVICE.type == "cuda":
        torch.cuda.empty_cache()
    return np.mean(preds, axis=0)


# ------------------------------------------------------------------ tahap 1: model
def run_quantile_models() -> dict:
    df = clock_features(load_cases(start=REGIME_END))
    tr, te = within_period_split(df)
    X_tr, y_tr_s = build_matrix(tr, PRE_STRICT_SPEC)
    X_te, y_te_s = build_matrix(te, PRE_STRICT_SPEC)
    y_tr, y_te = y_tr_s.to_numpy("float64"), y_te_s.to_numpy("float64")
    X_tr_p, X_te_p = prepare(X_tr, PRE_STRICT_SPEC), prepare(X_te, PRE_STRICT_SPEC)
    print(f"train={len(X_tr):,} test={len(X_te):,} | device {DEVICE} | seeds {SEEDS}")

    art_lgb = joblib.load(ARTIFACTS / "quantile_pre_arrival_strict.joblib")
    q_lgb = {q: art_lgb["models"][q].predict(X_te_p) for q in QUANTILES}
    st = np.maximum.accumulate(np.vstack([q_lgb[q] for q in QUANTILES]), axis=0)
    q_lgb = {q: st[i] for i, q in enumerate(QUANTILES)}

    Xa, Xb = build_dense(X_tr, X_te)
    preds = {q: [] for q in QUANTILES}
    seconds: dict[str, list[float]] = {}
    for q in QUANTILES:
        for seed in SEEDS:
            p, sec = train_quantile_mlp(q, Xa, Xb, y_tr, seed)
            preds[q].append(p)
            seconds.setdefault(f"q{int(q * 100)}", []).append(round(sec, 1))
        print(f"  q{int(q * 100):>2} MLP x{len(SEEDS)}: pinball {np.mean([pinball(y_te, p, q) for p in preds[q]]):.3f}")
    q_mlp = {q: np.mean(preds[q], axis=0) for q in QUANTILES}
    st = np.maximum.accumulate(np.vstack([q_mlp[q] for q in QUANTILES]), axis=0)
    q_mlp = {q: st[i] for i, q in enumerate(QUANTILES)}

    q_ens = {q: W_LGB * q_lgb[q] + (1 - W_LGB) * q_mlp[q] for q in QUANTILES}
    st = np.maximum.accumulate(np.vstack([q_ens[q] for q in QUANTILES]), axis=0)
    q_ens = {q: st[i] for i, q in enumerate(QUANTILES)}

    print("  residual konformal: LGB OOF 5-fold + MLP in-sample ...")
    oof_lgb = cv_oof(X_tr_p, y_tr_s, make_lgb, folds=5)
    resid_lgb = np.abs(y_tr - oof_lgb)
    pred50_in = W_LGB * oof_lgb + (1 - W_LGB) * insample_q50(Xa, y_tr)
    resid_ens = np.abs(y_tr - pred50_in)
    print(f"  lebar ±90%: LGB {np.quantile(resid_lgb, .9):.2f} j | ensemble {np.quantile(resid_ens, .9):.2f} j")

    def report_for(name: str, q: dict, resid: np.ndarray) -> dict:
        out: dict = {}
        for qq in QUANTILES:
            p = np.clip(q[qq], 0.5, None)
            out[f"q{int(qq * 100)}"] = {
                "coverage_pct": round(float(np.mean(y_te <= p) * 100), 2),
                "pinball": round(pinball(y_te, p, qq), 3),
                "mae_h": round(float(np.mean(np.abs(y_te - p))), 2),
            }
        p50, q90 = q[0.50], q[0.90]
        out["median_vs_baseline"] = {
            "median_model_mae_h": round(float(np.mean(np.abs(y_te - p50))), 2),
            "baseline_mae_h": round(float(np.mean(np.abs(y_te - np.median(y_tr)))), 2),
            "spearman_rho": round(float(spearmanr(y_te, p50).statistic), 4),
        }
        hit = (y_te > 96) & (q90 > 96)
        out["long_dwell_hit"] = {
            "recall_long_dwell_pct": round(float(hit.sum() / max((y_te > 96).sum(), 1) * 100), 2),
            "precision_long_dwell_pct": round(float(hit.sum() / max((q90 > 96).sum(), 1) * 100), 2),
            "q90_gt_96h_pct": round(float(np.mean(q90 > 96) * 100), 2),
        }
        width = {str(int(round((1 - a) * 100))): round(float(np.quantile(resid, 1 - a)), 2) for a in ALPHAS}
        out["conformal"] = {
            "width": width,
            "coverage_test_pct": {
                k: round(float(np.mean(np.abs(y_te - p50) <= w) * 100), 2) for k, w in width.items()
            },
        }
        out["model"] = name
        return out

    laporan = {
        "pre_arrival_strict": report_for("LGB quantile (produksi)", q_lgb, resid_lgb),
        "ensemble_lgb_mlp": report_for("Ensemble LGB+MLP", q_ens, resid_ens),
        "mlp_only": report_for("MLP quantile 3-seed", q_mlp, resid_lgb),
        "mlp_seconds_per_quantile": seconds,
        "mlp_config": {**MLP_CFG, "seeds": SEEDS, "device": str(DEVICE), "loss": "pinball (scaled target)"},
        "weights": {"lgb": W_LGB, "mlp": 1 - W_LGB},
    }
    (OUT / "quantile_report_ens.json").write_text(json.dumps(laporan, indent=2))
    joblib.dump({
        "spec": PRE_STRICT_SPEC, "quantiles": list(QUANTILES),
        "ensemble": {"weight_lgb": W_LGB, "mlp_config": MLP_CFG, "seeds": SEEDS,
                     "conformal_width_90": laporan["ensemble_lgb_mlp"]["conformal"]["width"]["90"]},
        "lgb_models": "artifacts/quantile_pre_arrival_strict.joblib (dipakai ulang)",
        "trained_at": pd.Timestamp.now().isoformat(),
    }, ARTIFACTS / "quantile_ensemble.joblib")

    for nama in ("pre_arrival_strict", "ensemble_lgb_mlp", "mlp_only"):
        r = laporan[nama]
        print(f"\n[{nama}] MAE q50 {r['median_vs_baseline']['median_model_mae_h']} | "
              f"rho {r['median_vs_baseline']['spearman_rho']} | "
              f"cov90 {r['conformal']['coverage_test_pct']['90']}% (lebar ±{r['conformal']['width']['90']} j)")
    return {"laporan": laporan, "q_lgb": q_lgb, "q_ens": q_ens, "q_mlp": q_mlp, "y_te": y_te}


# ------------------------------------------------------------------ tahap 2: triage
def run_triage(y_te: np.ndarray, q: dict) -> dict:
    from triage import classify

    hasil = {}
    order = {"FAST": 0, "MEDIUM": 1, "SLOW": 2}
    for nama, qq in q.items():
        p25, p50, p75, p90 = (np.asarray(qq[x]) for x in QUANTILES)
        th = {
            "fast_q50_h": round(float(np.quantile(p50, 0.40)), 1),
            "slow_q50_h": round(float(np.quantile(p50, 0.85)), 1),
            "slow_q90_h": round(float(np.quantile(p90, 0.70)), 1),
            "slow_median_min_h": max(60.0, round(float(np.quantile(p50, 0.72)), 1)),
            "basis": "kuantil prediksi pada test set periode stabil 2021-08..09",
            "n_test": int(len(p50)),
        }
        res = classify(p25, p50, p75, p90, th)
        lab = np.array([r.label for r in res])
        pos = np.array([order[x] for x in lab])
        kualitas = {}
        for nama_lab in ("FAST", "MEDIUM", "SLOW"):
            m = lab == nama_lab
            kualitas[nama_lab] = {
                "n": int(m.sum()),
                "share_pct": round(float(m.mean() * 100), 2),
                "true_median_h": round(float(np.median(y_te[m])), 2) if m.any() else None,
                "true_p90_h": round(float(np.quantile(y_te[m], 0.9)), 2) if m.any() else None,
                "pred_q50_median_h": round(float(np.median(p50[m])), 2) if m.any() else None,
            }
        hasil[nama] = {
            "thresholds": th,
            "label_quality": kualitas,
            "slow_fast_ratio": round(float((kualitas["SLOW"]["true_median_h"] or 0)
                                           / max(kualitas["FAST"]["true_median_h"] or 1, 1e-9)), 2),
            "spearman_label_vs_actual": round(float(pd.Series(pos).corr(pd.Series(y_te), method="spearman")), 4),
        }
        hasil[nama]["labels"] = lab
    hasil["agreement_pct"] = round(float(np.mean(hasil["lgb"]["labels"] == hasil["ens"]["labels"]) * 100), 2)
    (OUT / "triage_report_ens.json").write_text(json.dumps(
        {k: ({kk: vv for kk, vv in v.items() if kk != "labels"} if isinstance(v, dict) and "labels" in v else v)
         for k, v in hasil.items()}, indent=2, default=str))
    for k in ("lgb", "ens"):
        h = hasil[k]
        print(f"\n[triage {k}] ambang {{{', '.join(f'{a}={b}' for a, b in h['thresholds'].items() if a.endswith('_h'))}}}")
        for lab_name, v in h["label_quality"].items():
            print(f"  {lab_name:<7} n={v['n']:>5} ({v['share_pct']:>5.1f}%) med {v['true_median_h']:>6.1f} j "
                  f"p90 {v['true_p90_h']:>6.1f} j | q50 {v['pred_q50_median_h']:>6.1f} j")
        print(f"  rasio SLOW/FAST {h['slow_fast_ratio']} | rho label-aktual {h['spearman_label_vs_actual']}")
    print(f"  label ensemble == label LGB: {hasil['agreement_pct']}%")
    return hasil


if __name__ == "__main__":
    from ews_v3 import run_ews

    t0 = time.perf_counter()
    res = run_quantile_models()
    q = {"lgb": res["q_lgb"], "ens": res["q_ens"]}
    np.savez(OUT / "test_predictions.npz", y_te=res["y_te"],
             **{f"lgb_q{int(k * 100)}": v for k, v in q["lgb"].items()},
             **{f"ens_q{int(k * 100)}": v for k, v in q["ens"].items()})
    tri = run_triage(res["y_te"], q)
    ews = run_ews()
    (OUT / "summary.json").write_text(json.dumps({
        "quantile": res["laporan"],
        "triage": {k: v for k, v in tri.items() if k != "labels"},
        "ews": ews,
        "elapsed_s": round(time.perf_counter() - t0, 1),
    }, indent=2, default=str))
    print(f"\nSelesai {time.perf_counter() - t0:.0f}s -> {OUT}")
