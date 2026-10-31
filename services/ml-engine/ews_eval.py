"""Evaluasi EWS Dock-Sense (menutup gap proposal §3.6.2) — Confusion Matrix okupansi yard.

Rencana docs/DATASET-RESEARCH.md §4. Memakai dataset inti (Mendeley CC BY 4.0) saja.

  1. Deret okupansi yard per jam per blok: masuk = STACK, keluar = TRUCK_OUT.
     Blok diambil dari atribut baris DISCHARGE (event STACK sendiri tidak membawa YBLOCK).
  2. Ground truth: blok "akan melampaui ambang dalam H jam" (H = 6/12/24) pada 75 %
     (WARNING) dan 85 % (CRITICAL), sama dengan apps/server/.../alerts/engine.ts.
  3. Prediksi EWS (tanpa melihat TRUCK_OUT masa depan):
       proyeksi(t)  = TEU tercatat di yard pada t
                      + sum_{kedatangan terlihat} TEU * P(T > selang  | kelompok)
       P(tetap di blok selama x jam) = survival empiris STACK->TRUCK_OUT per
       (blok awal 0/1, ukuran kontainer) — bukan model dwell per kontainer.
       keputusan peringatan per kontainer: P(x) > 0.5  (keluar sebelum H jam dianggap pergi)
     Lalu koreksi-diri: proyeksi - median bias blok CALIBRATION_H terakhir
     (bias = proyeksi - okupansi tercatat; hanya informasi masa lalu).
  4. Pembanding: baseline = engine server saat ini (status tanpa horizon),
     baseline-oracle = okupansi tercatat ditambah kedatangan yang terbukti datang
     dalam horizon (batas atas prediksi: "apa model sempurna bisa capai").
  5. TP/FP/FN -> Precision, Recall, F1 per horizon x ambang.
  6. Lead time efektif event-level per episode (bukan tiap langkah 2 jam).

Kapasitas blok = okupansi puncak 1 jam blok itu pada periode evaluasi (nyata), sehingga
ambang 75 %/85 % bermakna relatif terhadap puncaknya sendiri.

Output: artifacts/ews_eval.json
Jalankan: python ews_eval.py [--since 2021-08-01] [--until 2021-09-30] [--step 1]
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

from features import PROCESSED, REGIME_END

ML_ROOT = Path(__file__).resolve().parent
ARTIFACTS = ML_ROOT / "artifacts"


def epoch_hour(ts) -> np.ndarray:
    """Jam Unix (int) dari datetime Series/DatetimeIndex/Timestamp.

    PENTING: astype('int64') pada datetime64[us] (default pandas 2.3+/3.x) memberi
    MICRO-detik, bukan nano-detik. Konversi eksplisit ke numpy datetime64[h] menghindari
    jebakan satuan (bug sempat muncul saat modul ini pertama ditulis).
    """
    if isinstance(ts, pd.Timestamp):
        ts = pd.DatetimeIndex([ts])
    arr = np.asarray(pd.to_datetime(ts).to_numpy(), dtype="datetime64[h]")
    return arr.astype("int64")


HORIZONS = [6, 12, 24]
OCCUPANCY_RATIO = {"WARNING": 0.75, "CRITICAL": 0.85}   # = alerts/engine.ts
ALERT_PROB = 0.50             # kontainer dianggap masih menempati slot bila P(tetap) > 50 %
MAX_HORIZON_H = 240           # survival empiris sampai umur 10 hari (data IQR <= 228 jam)
MIN_BLOCK_SHARE = 0.01        # blok < 1 % aktivitas dilewati (noise statistik)
CALIBRATION_H = 24 * 3
LEAD_WINDOW_H = 24


# ----------------------------------------------------------------- data
def load_obs() -> pd.DataFrame:
    cases = pd.read_parquet(PROCESSED / "cases_wide.parquet",
                            columns=["case_id", "ctr_size", "ts_stack", "ts_truck_out", "yard_block"])
    ev = pd.read_parquet(PROCESSED / "events.parquet", columns=["case_id", "activity", "start_ts"])
    ev["activity"] = ev["activity"].astype(str).str.upper()
    ev["start_ts"] = pd.to_datetime(ev["start_ts"], errors="coerce")
    ev = ev.dropna(subset=["start_ts"])

    st = ev.loc[ev["activity"] == "STACK", ["case_id", "start_ts"]].rename(columns={"start_ts": "t_stack"})
    out = ev.loc[ev["activity"] == "TRUCK_OUT", ["case_id", "start_ts"]].rename(columns={"start_ts": "t_out"})
    obs = st.merge(cases, on="case_id").merge(out, on="case_id", how="left")
    obs["size"] = np.where(pd.to_numeric(obs["ctr_size"], errors="coerce").eq(40), 2.0, 1.0)
    blk = ev.merge(cases[["case_id", "yard_block"]], on="case_id").dropna(subset=["yard_block"])
    blk = blk.groupby("case_id")["yard_block"].first().rename("block")
    obs = obs.merge(blk, on="case_id", how="left")
    moved = set(ev.loc[ev["activity"].isin(["STACK_MAIN_YARD", "STACK_TRK_BF_MAIN_YARD"]), "case_id"])
    obs["start01"] = obs["case_id"].isin(moved)      # masuk pertama kali ke blok sementara 0/1
    obs = obs[obs["block"].notna()].copy()
    # Belum keluar pada data = tersensor (kontainer masih di yard saat snapshot) -> masuk survival
    obs["censored"] = obs["t_out"].isna()
    obs["t_out"] = obs["t_out"].fillna(pd.Timestamp("2100-01-01"))
    return obs


def kept_blocks(obs: pd.DataFrame) -> list[str]:
    share = obs["block"].value_counts(normalize=True)
    return sorted(share[share >= MIN_BLOCK_SHARE].index.tolist())


def survival_tables(obs: pd.DataFrame) -> dict[tuple[bool, float], np.ndarray]:
    """Kurva P(T > x), x = 0..MAX_HORIZON_H, per (start01, ukuran), Kaplan-Meier (sensor masuk)."""
    from lifelines import KaplanMeierFitter

    grid = np.arange(0, MAX_HORIZON_H + 1, dtype=float)
    out: dict[tuple[bool, float], np.ndarray] = {}
    for start01, g in obs.groupby("start01"):
        g = g.reset_index(drop=True)
        dur = ((g["t_out"] - g["t_stack"]).dt.total_seconds() / 3600).to_numpy()
        for size in (1.0, 2.0):
            m = (g["size"] == size).to_numpy()
            d = dur[m]
            observed = (~g["censored"].to_numpy())[m]
            ok = np.isfinite(d) & (d >= 0)
            if ok.sum() < 30:
                continue
            kmf = KaplanMeierFitter().fit(d[ok], event_observed=observed[ok])
            out[(bool(start01), size)] = kmf.survival_function_at_times(grid).to_numpy()
    return out


def surv(tab: dict, start01: np.ndarray, size: np.ndarray, x: np.ndarray) -> np.ndarray:
    """P(T > x) per baris; fallback ke kelompok lain bila kelompok tidak tersedia."""
    xi = np.clip(np.round(np.asarray(x, dtype=float)), 0, MAX_HORIZON_H).astype(int)
    res = np.zeros(len(xi))
    keys = [(bool(b), float(s)) for b, s in zip(start01, size)]
    for key in set(keys):
        m = np.array([k == key for k in keys])
        curve = tab.get(key)
        if curve is None:
            curve = tab.get((key[0], 1.0)) if tab else None
        if curve is None and tab:
            curve = next(iter(tab.values()))
        res[m] = np.nan if curve is None else curve[xi[m]]
    return res


def stay_flag(tab: dict, start01: np.ndarray, size: np.ndarray, x: np.ndarray) -> np.ndarray:
    """Keputusan biner per kontainer: P(tetap di blok selama x jam) > 0.5."""
    p = surv(tab, start01, size, x) if tab else np.ones(len(x))
    return np.nan_to_num(p, nan=1.0) > ALERT_PROB


# ----------------------------------------------------------------- deret per blok
def block_series(block: str, obs: pd.DataFrame, tab: dict,
                 t0: pd.Timestamp, t1: pd.Timestamp, step_h: int, horizons: list[int]) -> dict:
    """Okupansi aktual + proyeksi EWS (tanpa TRUCK_OUT) per step_h jam."""
    m = (obs["block"] == block).to_numpy()
    s_h = epoch_hour(obs["t_stack"])[m]
    o_h = epoch_hour(obs["t_out"])[m]
    size = obs["size"].to_numpy()[m]
    start01 = obs["start01"].to_numpy()[m]

    h0 = int(min(s_h.min(), o_h.min()))
    h1 = int(max(s_h.max(), o_h.max())) + 2
    ent = np.bincount(s_h - h0, weights=size, minlength=h1 - h0 + 1).astype(float)
    ext = np.bincount(o_h - h0, weights=size, minlength=h1 - h0 + 1).astype(float)
    cum_e = np.concatenate([[0.0], np.cumsum(ent)])
    cum_x = np.concatenate([[0.0], np.cumsum(ext)])

    t_idx = np.arange(int(epoch_hour(t0)[0]), int(epoch_hour(t1)[0]) + 1, step_h)

    def occ(hours: np.ndarray) -> np.ndarray:
        k = np.clip(hours - h0, 0, len(ent) - 1)
        return np.maximum(cum_e[k + 1] - cum_x[k + 1], 0.0)

    hmax = max(horizons)
    raw = np.zeros(len(t_idx))
    oracle = np.zeros(len(t_idx))
    for i, t in enumerate(t_idx):
        rec = occ(np.array([t]))[0]
        in_yard = (s_h <= t) & (o_h > t)
        val = float(size[in_yard].sum())
        fut = (s_h > t) & (s_h <= t + hmax)
        if fut.any():
            d = (s_h[fut] - t).astype(float)
            # P(tetap di blok selama d jam); kontainer yang pasti keluar sebelum t+hmax
            # tidak menambah slot sehingga oracle = tercatat + kedatangan yang memang datang.
            val += float(np.sum(size[fut] * stay_flag(tab, start01[fut], size[fut], d)))
        raw[i] = val
        # Oracle: tercatat (data) + kedatangan yang benar-benar terjadi dalam horizon,
        # dikurangi yang keluar sebelum horizon (slot dipakai pada saat puncak).
        oracle[i] = rec + float(np.sum(size[fut] * (1.0 - (o_h[fut] <= t + hmax))))

    # Normalisasi: raw memakai okupansi "tercatat" (in_yard) yang bisa berbeda dengan
    # cum-in - cum-out jika ada timestamp janggal; pakai rec sebagai acuan konsisten.
    corr = np.zeros(len(t_idx))
    for i, t in enumerate(t_idx):
        corr[i] = raw[i] - occ(np.array([t]))[0]
    actual = occ(t_idx)
    # Koreksi-diri: bias = proyeksi - okupansi tercatat, median CALIBRATION_H terakhir.
    proj = np.zeros(len(t_idx))
    for i, t in enumerate(t_idx):
        past = t_idx < t
        if not past.any():
            proj[i] = raw[i]
            continue
        recent = past & (t_idx >= t - CALIBRATION_H)
        win = recent if recent.any() else past
        proj[i] = raw[i] - float(np.median(corr[win]))
    proj = np.maximum(proj, 0.0)
    return {"t": t_idx, "actual": actual, "ews": proj, "oracle": oracle,
            "capacity": float(actual.max())}


# ----------------------------------------------------------------- metrik
def confusion(pred_flag: np.ndarray, target: np.ndarray) -> dict:
    tp = int(np.sum(pred_flag & target))
    fp = int(np.sum(pred_flag & ~target))
    fn = int(np.sum(~pred_flag & target))
    tn = int(np.sum(~pred_flag & ~target))
    prec = tp / (tp + fp) if tp + fp else 0.0
    rec = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
    return {"TP": tp, "FP": fp, "FN": fn, "TN": tn,
            "precision": round(prec, 4), "recall": round(rec, 4), "f1": round(f1, 4)}


def lead_time(t_idx: np.ndarray, flag: np.ndarray, target: np.ndarray, step_h: int) -> dict:
    """Lead event-level: untuk setiap episode target yang flag-nya pernah ON, jarak (jam)
    antara langkah pertama ON dan langkah episode, dibatasi LEAD_WINDOW_H."""
    episodes, i = [], 0
    while i < len(target):
        if target[i]:
            j = i
            while j + 1 < len(target) and target[j + 1]:
                j += 1
            episodes.append((i, j))
            i = j + 1
        else:
            i += 1
    leads = []
    for a, _ in episodes:
        lo = max(0, a - LEAD_WINDOW_H // step_h)
        on = np.where(flag[lo:a + 1])[0]
        if len(on):
            leads.append((a - (lo + on[0])) * step_h)
    return {"episodes": len(episodes), "episodes_with_alert": len(leads), "leads": leads}


def summarize_leads(leads: list[int]) -> dict:
    return {
        "episodes": int(sum(x["episodes"] for x in leads)),
        "episodes_with_alert": int(sum(x["episodes_with_alert"] for x in leads)),
        "median_h": round(float(np.median(np.concatenate([x["leads"] for x in leads] or [[0]]))), 1),
        "mean_h": round(float(np.mean(np.concatenate([x["leads"] for x in leads] or [[0]]))), 1),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--since", default=str(REGIME_END.date()))
    ap.add_argument("--until", default="2021-09-30")
    ap.add_argument("--step", type=int, default=1, help="resolusi evaluasi (jam)")
    args = ap.parse_args()

    obs = load_obs()
    tab = survival_tables(obs)
    blocks = kept_blocks(obs)
    t0, t1 = pd.Timestamp(args.since), pd.Timestamp(args.until)
    step = args.step
    print(f"observasi {len(obs):,} kontainer | tersensor {int(obs['censored'].sum())} | "
          f"{len(blocks)} blok (>= {MIN_BLOCK_SHARE:.0%}) | jendela {t0.date()}..{t1.date()} "
          f"| step {step} jam")
    for (start01, size), curve in sorted(tab.items()):
        print(f"  survival start01={start01} size={size:.0f}  P(&24h)={curve[24]:.3f} "
              f"P(&48h)={curve[48]:.3f} P(&96h)={curve[96]:.3f}")

    series = {b: block_series(b, obs, tab, t0, t1, step, HORIZONS) for b in blocks}
    for b, s in series.items():
        print(f"  {b:<4} kapasitas(simulasi) {s['capacity']:>5.0f} TEU | median {np.median(s['actual']):>5.0f} "
              f"| p90 {np.quantile(s['actual'], 0.9):>5.0f}")

    results = {}
    for thr_name, ratio in OCCUPANCY_RATIO.items():
        for h in HORIZONS:
            k = h // step
            pred_f, base_f, orac_f, tgt_f = [], [], [], []
            leads_ews, leads_base = [], []
            for s in series.values():
                # GT: okupansi maksimum dalam (t, t+H]. Ekor jendela: sisa horizon saja.
                fut = pd.Series(s["actual"]).rolling(k + 1, min_periods=1).max().shift(-k).to_numpy()
                fut = np.where(np.isnan(fut), s["actual"], fut)
                tgt = fut >= ratio * s["capacity"]
                pred = s["ews"] >= ratio * s["capacity"]
                base = s["actual"] >= ratio * s["capacity"]
                orac = fut >= ratio * s["capacity"]
                pred_f.append(pred)
                base_f.append(base)
                orac_f.append(orac)
                tgt_f.append(tgt)
                leads_ews.append(lead_time(s["t"], pred, tgt, step))
                leads_base.append(lead_time(s["t"], base, tgt, step))
            pred_f, base_f, orac_f, tgt_f = map(np.concatenate, (pred_f, base_f, orac_f, tgt_f))
            same = float(np.mean(base_f == tgt_f)) * 100
            cm, cm_base, cm_orac = confusion(pred_f, tgt_f), confusion(base_f, tgt_f), confusion(orac_f, tgt_f)
            results[f"{thr_name}_{h}h"] = {
                "threshold_ratio": ratio,
                "horizon_h": h,
                "steps": int(len(tgt_f)),
                "target_positive_pct": round(float(tgt_f.mean() * 100), 2),
                "label_persistence_pct": round(same, 2),
                "ews": cm,
                "baseline_now": cm_base,
                "baseline_oracle_arrivals": cm_orac,
                "lead_ews": summarize_leads(leads_ews),
                "lead_baseline": summarize_leads(leads_base),
            }
            r = results[f"{thr_name}_{h}h"]
            print(f"\n[{thr_name} <= {h}h] target +{r['target_positive_pct']}% dari {r['steps']} langkah "
                  f"| label sama dengan server-now: {same:.1f}%")
            for name, c in [("EWS", cm), ("server-now", cm_base), ("oracle-arr", cm_orac)]:
                print(f"   {name:<11} TP={c['TP']:>5} FP={c['FP']:>5} FN={c['FN']:>5} TN={c['TN']:>5} "
                      f"P={c['precision']:.3f} R={c['recall']:.3f} F1={c['f1']:.3f}")
            print(f"   lead EWS median {r['lead_ews']['median_h']}h "
                  f"({r['lead_ews']['episodes_with_alert']}/{r['lead_ews']['episodes']} episode) "
                  f"| server-now median {r['lead_baseline']['median_h']}h")

    report = {
        "variant": "ews_occupancy_projection",
        "data": "dataset inti (Mendeley CC BY 4.0); TRUCK_OUT masa depan tidak dipakai",
        "window": {"start": str(t0), "end": str(t1)},
        "step_h": step,
        "thresholds": OCCUPANCY_RATIO,
        "capacity_definition": "puncak okupansi 1 jam blok pada periode evaluasi; "
                               "software yard-blocks reaktif (dok. §8)",
        "model_note": "Proyeksi = TEU tercatat + kedatangan terlihat x survival empiris "
                      "(Kaplan-Meier) dengan keputusan P>0.5, dikoreksi median bias 3 hari terakhir.",
        "survival_note": "Dataset inti tidak memiliki kasus aktif ('in yard') layaknya dataset "
                         "sintetis; survival di sini dipakai sebagai estimator P(tetap), bukan "
                         "pengganti censoring yang sesungguhnya.",
        "blocks": {b: {"capacity_teu": round(s["capacity"], 0),
                       "median_occ": round(float(np.median(s["actual"])), 0),
                       "p90_occ": round(float(np.quantile(s["actual"], 0.9)), 0)}
                   for b, s in series.items()},
        "caveat": [
            "Dataset inti tidak punya timestamp BAPLIE per kontainer ataupun entitas kapal, "
            "sehingga kedatangan 'terlihat' memakai STACK historis ala oracle-visibility. "
            "Angka ini batas atas, bukan kinerja operasional nyata.",
            "Kapasitas blok nyata tidak ada di dataset (yard-blocks software reaktif); "
            "'capacity_teu' = puncak historis blok dan hanya untuk membuat ambang relatif.",
            "Nilai ORACLE (baseline_oracle_arrivals) = proyeksi yang tahu kedatangan pasti; "
            "selisih EWS vs oracle menunjukkan ruang perbaikan kalau jadwal kapal tersedia.",
        ],
        "results": results,
    }
    (ARTIFACTS / "ews_eval.json").write_text(json.dumps(report, indent=2))
    print("\nSaved -> artifacts/ews_eval.json")


if __name__ == "__main__":
    main()
