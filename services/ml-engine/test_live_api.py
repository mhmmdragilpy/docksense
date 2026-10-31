"""Uji `/model-info` ML engine yang sedang berjalan (subset kontrak API).

Dijalankan otomatis oleh test_api.py (skip bila server tidak hidup di 127.0.0.1:8000),
sehingga `pytest test_api.py -q` tetap berfungsi tanpa server.

Jalankan manual: python test_live_api.py
"""

from __future__ import annotations

import json
import urllib.request

BASE = "http://127.0.0.1:8000"


def get(path: str):
    with urllib.request.urlopen(BASE + path, timeout=10) as r:  # nosec - alamat lokal
        return r.status, json.loads(r.read())


def main() -> None:
    status, health = get("/health")
    print(f"/health {status}: variant={health.get('variant')} "
          f"quantiles={health.get('quantiles')}")

    status, info = get("/model-info")
    kp = info.get("kproto", {})
    print(f"/model-info {status}: features={info.get('features')}")
    print(f"  data_window={info.get('data_window')}")
    print(f"  kproto: k={kp.get('best_k')} silhouette={kp.get('silhouette')} "
          f"cat={kp.get('features_categorical')}")
    print("  metrics lightgbm:",
          {k: v for k, v in info["metrics"]["lightgbm"].items()
           if k in {"mae_h", "rmse_h", "spearman_rho", "within_24h_pct"}})


if __name__ == "__main__":
    main()
