"""Verifikasi konsistensi artefak Dock-Sense sebelum penulisan laporan.

Membandingkan:
  metrics.json / model_card.json : hasil train.py
  quantile_report.json           : hasil train_quantile.py
  triage_report.json             : hasil triage.py
  kproto_report.json             : hasil train_kproto.py
  ews_eval.json                  : hasil ews_eval.py
  sensitivity.json               : hasil sensitivity.py
  RESULTS.md                     : teks laporan (regex MAE)
"""

from __future__ import annotations

import json
import re
from pathlib import Path

A = Path(__file__).resolve().parent / "artifacts"
ML = Path(__file__).resolve().parent


def load(name: str):
    p = A / name
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def main() -> None:
    metrics = load("metrics.json") or {}
    card = load("model_card.json") or {}
    quant = load("quantile_report.json") or {}
    triage = load("triage_report.json") or {}
    kproto = load("kproto_report.json") or {}
    ews = load("ews_eval.json") or {}
    sens = load("sensitivity.json") or []

    print("=" * 78)
    print("1. RUANG LINGKUP DATA")
    print("=" * 78)
    r = {v["variant"]: v for v in metrics.values()} if isinstance(metrics, dict) else {}
    for name, v in r.items():
        print(f"  {name:<20} n_train={v['n_train']:>6,}  n_test={v['n_test']:>6,}  split={v['split']}")
    print(f"  data_window         {card.get('data_window')}")

    print("\n" + "=" * 78)
    print("2. METRIK MODEL MEDIAN (train.py)")
    print("=" * 78)
    print(f"  {'varian':<20} {'model':<16} {'RMSE':>8} {'MAE':>8} {'rho':>7}")
    for name, v in r.items():
        models = v.get("models") or v.get("metrics") or {}
        for mdl in ("lightgbm", "xgboost", "ensemble_median", "baseline_median"):
            m = models.get(mdl)
            if not m:
                continue
            print(f"  {name:<20} {mdl:<16} {m['rmse_h']:>8.2f} {m['mae_h']:>8.2f} {m['spearman_rho']:>7.3f}")

    print("\n" + "=" * 78)
    print("3. QUANTILE (train_quantile.py)")
    print("=" * 78)
    for var, q in quant.items():
        if not isinstance(q, dict):
            continue
        mv = q.get("median_vs_baseline", {})
        print(f"  {var:<22} q50 MAE={mv.get('median_model_mae_h')}  rho={mv.get('spearman_rho')}  "
              f"recall_long={q.get('long_dwell_hit', {}).get('recall_long_dwell_pct')}")

    print("\n" + "=" * 78)
    print("4. TRIAGE (triage.py)")
    print("=" * 78)
    print(f"  ambang: {triage.get('thresholds')}")
    print(f"  distribusi: {triage.get('distribution_pct')}")
    print(f"  spearman label vs aktual: {triage.get('spearman_label_vs_actual')}")

    print("\n" + "=" * 78)
    print("5. K-PROTOTYPES (train_kproto.py)")
    print("=" * 78)
    print(f"  n_samples={kproto.get('n_samples'):,}  best_k={kproto.get('best_k')}  "
          f"silhouette={kproto.get('silhouette')}")
    print(f"  silhouette per k: {kproto.get('silhouette_by_k')}")

    print("\n" + "=" * 78)
    print("6. EVALUASI EWS")
    print("=" * 78)
    if ews:
        print(f"  variant={ews.get('variant')}  step_h={ews.get('step_h')}")
        print(f"  capacity_definition: {ews.get('capacity_definition')}")
        for k in ("precision", "recall", "f1", "confusion_matrix", "lead_time_h", "summary"):
            if k in ews:
                print(f"  {k}: {json.dumps(ews[k], default=str)[:220]}")

    print("\n" + "=" * 78)
    print("7. SENSITIVITY (dekomposisi preprocessing)")
    print("=" * 78)
    for s in sens if isinstance(sens, list) else []:
        print(f"  {s.get('skenario', '')[:52]:<52} MAE={s.get('mae_h')}  rho={s.get('spearman_rho')}")

    print("\n" + "=" * 78)
    print("8. KONSISTENSI TERHADAP RESULTS.md")
    print("=" * 78)
    rmd = (ML / "RESULTS.md").read_text(encoding="utf-8")
    maes = re.findall(r"MAE[^\d]{0,20}(\d+[,.]\d+)\s*h", rmd)
    rho = re.findall(r"ρ\s*=\s*(\d[,.]\d+)", rmd)
    print(f"  angka MAE di RESULTS.md : {sorted(set(maes))}")
    print(f"  angka rho di RESULTS.md : {sorted(set(rho))}")
    print(f"  MAE model nyata         : {r['pre_arrival_strict']['models']['lightgbm']['mae_h']}")
    print(f"  rho model nyata         : {r['pre_arrival_strict']['models']['lightgbm']['spearman_rho']}")
    actual_mae = r["pre_arrival_strict"]["models"]["lightgbm"]["mae_h"]
    candidates = {
        str(actual_mae),
        f"{actual_mae:.2f}",
        f"{actual_mae:.2f}".replace(".", ","),
    }
    stale = not any(c in rmd for c in candidates)
    print(f"\n  >>> RESULTS.md {'OUTDATED' if stale else 'up-to-date'} terhadap metrics.json")


if __name__ == "__main__":
    main()
