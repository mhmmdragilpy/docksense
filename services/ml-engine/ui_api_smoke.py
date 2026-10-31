"""Smoke test API perubahan Sesi B (cek cepat, tanpa mengubah data).

    .\\.venv\\Scripts\\python.exe ui_api_smoke.py
"""
import json
import sys
import urllib.request

API = "http://127.0.0.1:4000"
fails: list[str] = []


def get(path: str) -> dict:
    with urllib.request.urlopen(f"{API}{path}", timeout=30) as r:
        return json.load(r)


def cek(name: str, cond: bool, detail: str = "") -> None:
    print(("PASS " if cond else "FAIL ") + name + (f" - {detail}" if not cond else ""))
    if not cond:
        fails.append(name)


if __name__ == "__main__":
    b = get("/api/yard/blocks")
    dims = all(isinstance(x.get(k), int) for x in b["data"] for k in ("maxBays", "maxRows", "maxTiers"))
    cek("blocks mengirim maxBays/maxRows/maxTiers", dims)
    cek("dimensi berbeda antar blok (tidak hardcode 40x12)", len({(x["maxBays"], x["maxRows"]) for x in b["data"]}) > 1)

    c = get("/api/containers?limit=200")
    origins = {x.get("origin") for x in c["data"]}
    if not c["data"]:
        cek("containers kosong (DB baru) — origin diuji saat ada data", True)
    else:
        cek("containers punya origin", origins <= {"BAPLIE", "SIMULASI"}, str(origins))
        cek("origin SIMULASI hanya untuk id MNF-*", all((x["origin"] == "SIMULASI") == x["id"].startswith("MNF-") for x in c["data"]))

    h = get("/api/alerts/history?limit=5")
    cek("alerts/history mengembalikan isi + flag isResolved", isinstance(h["data"], list) and all("isResolved" in x for x in h["data"]) if h["data"] else isinstance(h["data"], list))

    m = get("/api/ml/model-info")
    cov = (m["data"].get("empirical_coverage_pct") or {}).get("90")
    cek("model-info meneruskan cakupan empiris 90%", cov is not None and abs(cov - 90.04) < 1e-6, str(cov))
    cek("model-info MAE 25.477 h", abs(m["data"]["metrics"]["lightgbm"]["mae_h"] - 25.477) < 1e-9)

    print(f"\n{len(fails)} gagal")
    sys.exit(1 if fails else 0)
