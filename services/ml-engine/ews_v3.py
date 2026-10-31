"""EWS ensemble: uji apakah Proyeksi 50% LGB + 50% MLP mengalahkan deteksi reaktif.

Dua moda proyeksi, keduanya TANPA melihat TRUCK_OUT masa depan:

  PRODUKSI   : survival global in-sample (Kaplan-Meier pada seluruh periode) — persis
               seperti `ews_eval.py`. Ini "batas atas" karena survival dibangun dari
               data termasuk periode evaluasi.
  WALK-FWD   : survival P(tertinggal > H | jam masuk) dihitung ulang tiap trace hanya
               memakai trace yang keluar sebelum t (60 trace terakhir) — kelas true
               walk-forward, tanpa kebocoran.

Prediksi dwell per kontainer pilihan evaluasi hanya dari test set (model tidak melihat
kontainer itu). Blok pembanding (baseline sekarang / oracle) sama dengan `ews_eval.py`.

Output: artifacts/experiments/ensemble/ews_eval_ens.json
"""

from __future__ import annotations

import json
import time
from pathlib import Path

import numpy as np
import pandas as pd

import ews_eval as E
from features import PRE_STRICT_SPEC, PROCESSED

ML_ROOT = Path(__file__).resolve().parent
ARTIFACTS = ML_ROOT / "artifacts"
OUT = ARTIFACTS / "experiments" / "ensemble"
N_TRACE = 0  # 0 = expanding (semua trace selesai sebelum t)


def _survival_batch(hist: pd.DataFrame, start01: np.ndarray, size: np.ndarray,
                    x: np.ndarray) -> np.ndarray:
    """Vektor: P(durasi > x) per kontainer dengan lookup (kelompok, jam) ter-cache."""
    out = np.ones(len(x))
    if len(hist) < 20:
        return out
    h01, hsz, hd = hist["start01"].to_numpy(), hist["size"].to_numpy(), hist["dur"].to_numpy()
    # durasi unik per kelompok cukup kecil untuk disimpan sebagai tabel
    for grp in ((False, 1.0), (False, 2.0), (True, 1.0), (True, 2.0)):
        m = (start01 == grp[0]) & (size == grp[1])
        if not m.any():
            continue
        ref = hd[(h01 == grp[0]) & (hsz == grp[1])]
        if len(ref) < 20:
            continue
        xs = np.unique(np.asarray(x[m]))
        surv = (ref[None, :] > xs[:, None]).mean(axis=1)
        idx = np.searchsorted(xs, x[m])
        out[m] = surv[idx]
    return out


def _survival_from(hist: pd.DataFrame, start01: bool, size: float, x: np.ndarray) -> np.ndarray:
    """P(durasi > x) empiris dari trace selesai; fallback 1.0 bila trace terlalu sedikit."""
    m = (hist["start01"] == start01) & (hist["size"] == size)
    d = hist.loc[m, "dur"].dropna().to_numpy()
    if len(d) < 20:
        return np.ones(len(x))
    return (d[None, :] > np.asarray(x)[:, None]).mean(axis=1)


def project_block(block: str, obs: pd.DataFrame, estimate: pd.Series, mode: str,
                  t0: pd.Timestamp, t1: pd.Timestamp, step: int) -> dict:
    """Okupansi aktual + proyeksi EWS per blok.

    mode:
      global  - P(tetap) dari Kaplan-Meier in-sample (persis perilaku produksi)
      walkfwd - P(tetap) empiris dari SEMUA trace yang sudah keluar sebelum t (expanding)
      dwell   - P(tetap) = 1 bila prediksi q90 kontainer (model test-set) > jam tunggu
    TRUCK_OUT masa depan tidak pernah dipakai untuk proyeksi.
    """
    m = (obs["block"] == block).to_numpy()
    sub = obs.loc[m]
    s_h = E.epoch_hour(sub["t_stack"])
    o_h = E.epoch_hour(sub["t_out"])
    size = sub["size"].to_numpy()
    start01 = sub["start01"].to_numpy()
    num_h = E.epoch_hour(sub["t_out"].where(~sub["censored"]))
    dur = np.where(sub["censored"].to_numpy(), np.nan, num_h - s_h)
    est = estimate.reindex(sub["case_id"]).to_numpy()

    h0 = int(min(s_h.min(), o_h.min()))
    h1 = int(max(s_h.max(), o_h.max())) + 2
    ent = np.bincount(s_h - h0, weights=size, minlength=h1 - h0 + 1).astype(float)
    ext = np.bincount(o_h - h0, weights=size, minlength=h1 - h0 + 1).astype(float)
    cum_e = np.concatenate([[0.0], np.cumsum(ent)])
    cum_x = np.concatenate([[0.0], np.cumsum(ext)])
    t_idx = np.arange(int(E.epoch_hour(t0)[0]), int(E.epoch_hour(t1)[0]) + 1, step)

    def occ(hours: np.ndarray) -> np.ndarray:
        k = np.clip(hours - h0, 0, len(ent) - 1)
        return np.maximum(cum_e[k + 1] - cum_x[k + 1], 0.0)

    tab_global = E.survival_tables(obs) if mode == "global" else None
    hist_all = pd.DataFrame({"start01": start01, "size": size, "s_h": s_h,
                             "end_h": np.where(np.isnan(dur), np.inf, s_h + np.nan_to_num(dur)),
                             "dur": dur}).dropna(subset=["dur"])

    raw = np.zeros(len(t_idx))
    oracle = np.zeros(len(t_idx))
    hmax = max(E.HORIZONS)
    for i, t in enumerate(t_idx):
        rec = occ(np.array([t]))[0]
        val = float(size[(s_h <= t) & (o_h > t)].sum())
        fut = (s_h > t) & (s_h <= t + hmax)
        if fut.any():
            d = (s_h[fut] - t).astype(float)
            if mode == "global":
                p = E.stay_flag(tab_global, start01[fut], size[fut], d)
            elif mode == "dwell":
                e = np.nan_to_num(est[fut], nan=1.0)
                p = (e > d).astype(float)
            else:
                # "expanding": seluruh trace yang keluar sebelum t (tanpa batas 60).
                recent = hist_all[hist_all["end_h"] <= t]
                p = _survival_batch(recent, start01[fut], size[fut], d)
            val += float(np.sum(size[fut] * p))
        raw[i] = val
        oracle[i] = rec + float(np.sum(size[fut] * (1.0 - (o_h[fut] <= t + hmax))))

    actual = occ(t_idx)
    corr = raw - actual
    proj = np.zeros(len(t_idx))
    for i, t in enumerate(t_idx):
        past = t_idx < t
        if not past.any():
            proj[i] = raw[i]
            continue
        win = past & (t_idx >= t - E.CALIBRATION_H)
        proj[i] = raw[i] - float(np.median(corr[win if win.any() else past]))
    return {"t": t_idx, "actual": actual, "ews": np.maximum(proj, 0.0), "oracle": oracle,
            "capacity": float(actual.max())}


def _score(series: dict, step: int) -> dict:
    out = {}
    for thr_name, ratio in E.OCCUPANCY_RATIO.items():
        for h in E.HORIZONS:
            k = h // step
            pred_f, base_f, orac_f, tgt_f, leads = [], [], [], [], []
            for s in series.values():
                fut = pd.Series(s["actual"]).rolling(k + 1, min_periods=1).max().shift(-k).to_numpy()
                fut = np.where(np.isnan(fut), s["actual"], fut)
                tgt = fut >= ratio * s["capacity"]
                pred = s["ews"] >= ratio * s["capacity"]
                base = s["actual"] >= ratio * s["capacity"]
                pred_f.append(pred)
                base_f.append(base)
                orac_f.append(fut >= ratio * s["capacity"])
                tgt_f.append(tgt)
                leads.append(E.lead_time(s["t"], pred, tgt, step))
            pred_f, base_f, orac_f, tgt_f = map(np.concatenate, (pred_f, base_f, orac_f, tgt_f))
            out[f"{thr_name}_{h}h"] = {
                "threshold_ratio": ratio, "horizon_h": h, "steps": int(len(tgt_f)),
                "target_positive_pct": round(float(tgt_f.mean() * 100), 2),
                "label_persistence_pct": round(float(np.mean(base_f == tgt_f) * 100), 2),
                "ews": E.confusion(pred_f, tgt_f),
                "baseline_now": E.confusion(base_f, tgt_f),
                "oracle": E.confusion(orac_f, tgt_f),
                "lead_ews": E.summarize_leads(leads),
            }
    return out


def run_ews(elapsed_start: float | None = None) -> dict:
    t_start = time.perf_counter()
    npz = np.load(OUT / "test_predictions.npz")
    q50_ens = pd.Series(npz["ens_q50"], index=np.arange(len(npz["ens_q50"])))
    q90_ens = pd.Series(npz["ens_q90"])

    from features import load_cases, within_period_split

    df_cases = load_cases(start="2021-08-01")
    _, test = within_period_split(df_cases)
    obs = E.load_obs()
    # q90 ensemble hanya tersedia untuk kontainer test (model tidak melihatnya saat latih).
    # Kontainer lain di periode evaluasi diisi NaN -> moda "dwell" jatuh ke survival walk-forward.
    est90 = pd.Series(q90_ens.to_numpy(), index=test["case_id"].to_numpy()).reindex(obs["case_id"])
    blocks = E.kept_blocks(obs)
    t0, t1, step = pd.Timestamp("2021-08-01"), pd.Timestamp("2021-09-30"), 1
    hasil: dict = {"config": {"blocks": blocks, "window": [str(t0), str(t1)], "step_h": step,
                              "estimate": "q50_ens / q90_ens dari ensemble (test set)"}}
    for mode in ("global", "walkfwd", "dwell"):
        series = {b: project_block(b, obs, est90, mode, t0, t1, step) for b in blocks}
        hasil[mode] = _score(series, step)
        print(f"[{mode}]")
        for key, r in hasil[mode].items():
            e, b, o = r["ews"], r["baseline_now"], r["oracle"]
            print(f"  {key:<14} target {r['target_positive_pct']:>5.1f}% | "
                  f"EWS P{e['precision']:.2f}/R{e['recall']:.2f}/F1{e['f1']:.2f} | "
                  f"now P{b['precision']:.2f}/R{b['recall']:.2f}/F1{b['f1']:.2f} | "
                  f"oracle F1 {o['f1']:.2f} | lead {r['lead_ews']['median_h']}h "
                  f"({r['lead_ews']['episodes_with_alert']}/{r['lead_ews']['episodes']})")

    prod = json.loads((ARTIFACTS / "ews_eval.json").read_text())["results"]
    delta = {}
    for key in hasil["dwell"]:
        b = prod.get(key, {}).get("ews", {}).get("f1")
        row = {"prod_ews_f1": b}
        for moda in ("global", "walkfwd", "dwell"):
            a = hasil[moda][key]["ews"]["f1"]
            row[f"{moda}_f1"] = a
            row[f"delta_{moda}"] = round(float(a - b), 4) if b is not None else None
        delta[key] = row
    hasil["delta_vs_production"] = delta
    print("\nΔ F1 (ensemble vs EWS produksi):", {k: v["delta_dwell"] for k, v in delta.items()})
    hasil["note"] = ("Proyeksi memakai prediksi dwell test-set (model tidak melihat kontainer) "
                     "dan survival global vs walk-forward; TRUCK_OUT masa depan tidak dipakai. "
                     "Untuk kontainer test, P(tetap) diturunkan dari prediksi, bukan survival "
                     "in-sample seperti produksi, sehingga perbandingan tidak bias ke ensemble.")
    hasil["runtime_s"] = round(time.perf_counter() - t_start, 1)
    (OUT / "ews_eval_ens.json").write_text(json.dumps(hasil, indent=2, default=str))
    return hasil


if __name__ == "__main__":
    run_ews()
