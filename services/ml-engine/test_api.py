"""Tes kontrak API ML engine. Jalankan: pytest -q (dari services/ml-engine)."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from main import app

VALID = {
    "container_id": "TEST-001",
    "ctr_size": 40,
    "gross_ton": 24.5,
    "ctr_type": "DRY",
    "job_del_doctype": "SPPB",
    "lead_baplie_atb_h": 22.0,
    "baplie_hour": 9,
    "arrival_month": 9,
    "arrival_dow": 1,
    "yard_block": "I",
}


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert len(body["quantiles"]) == 4


def test_predict_single(client):
    r = client.post("/predict/dwell-time", json=VALID)
    assert r.status_code == 200
    b = r.json()
    q = b["quantiles"]
    # monotonisitas kuantil wajib terjaga
    assert q["q25"] <= q["q50"] <= q["q75"] <= q["q90"]
    assert b["predicted_dwell_hours"] == pytest.approx(q["q50"])
    assert b["interval"]["low_hours"] <= q["q50"] <= b["interval"]["high_hours"]
    assert b["cluster_label"] in ("FAST", "MEDIUM", "SLOW")
    assert b["recommended_block"] != ""


def test_predict_rejects_bad_size(client):
    bad = {**VALID, "ctr_size": 30}
    assert client.post("/predict/dwell-time", json=bad).status_code == 422


def test_predict_rejects_nan_like_weight(client):
    bad = {**VALID, "gross_ton": -5}
    assert client.post("/predict/dwell-time", json=bad).status_code == 422


def test_batch_preserves_order(client):
    items = [{**VALID, "container_id": f"B-{i}"} for i in range(5)]
    r = client.post("/predict/batch", json={"containers": items})
    assert r.status_code == 200
    b = r.json()
    assert b["total"] == 5
    assert [d["container_id"] for d in b["data"]] == [f"B-{i}" for i in range(5)]


def test_batch_rejects_empty(client):
    assert client.post("/predict/batch", json={"containers": []}).status_code == 422


def test_reefer_goes_to_reefer_block(client):
    r = client.post("/predict/dwell-time", json={**VALID, "ctr_type": "RFR"}).json()
    assert r["recommended_block"] in ("L", "M", "Z", "YY")


def test_hazard_block_isolated(client):
    r = client.post("/predict/dwell-time", json={**VALID, "ctr_type": "TNK"}).json()
    assert r["recommended_block"] in ("Z", "YY")


def test_allocate_matches_prediction(client):
    r = client.post("/allocate", json={"containers": [VALID]})
    assert r.status_code == 200
    b = r.json()
    assert len(b["assignments"]) == 1
    a = b["assignments"][0]
    assert a["block_id"] != "UNASSIGNED"
    assert a["tier"] >= 1 and a["bay"] >= 1 and a["row"] >= 1
    assert a["label"] == client.post("/predict/dwell-time", json=VALID).json()["cluster_label"]


def test_model_info_exposes_metrics(client):
    m = client.get("/model-info").json()
    assert m["variant"] == "pre_arrival_strict"
    assert m["metrics"]["lightgbm"]["mae_h"] > 0
    assert isinstance(m["features"], list) and len(m["features"]) >= 8


def test_leakage_features_absent(client):
    m = client.get("/model-info").json()
    for forbidden in ("customs_wait_hours", "gate_wait_hours", "ts_truck_out"):
        assert forbidden not in m["features"]


def test_model_info_consistent_with_kproto_report(client):
    """Regresi: /model-info harus sama dengan artifacts yang dimuat (k & silhouette)."""
    import json
    from pathlib import Path

    m = client.get("/model-info").json()["kproto"]
    report = json.loads((Path(__file__).parent / "artifacts" / "kproto_report.json").read_text())
    assert m["best_k"] == report["best_k"]
    assert m["silhouette"] == report["silhouette"]
    assert m["features_numeric"] == report["features_numeric"]
    assert m["features_categorical"] == report["features_categorical"]


def test_kproto_report_consistency():
    import json
    from pathlib import Path

    report = json.loads((Path(__file__).parent / "artifacts" / "kproto_report.json").read_text())
    assert report["best_k"] in {s["k"] for s in report["k_search"]}
    row = next(s for s in report["k_search"] if s["k"] == report["best_k"])
    assert report["silhouette"] == row["silhouette"]
    assert row["min_cluster_pct"] >= 15.0


def test_predict_includes_live_kproto_and_xgboost(client):
    r = client.post("/predict/dwell-time", json={**VALID, "shipping_line": "MSKU"})
    assert r.status_code == 200
    b = r.json()
    assert b["xgb_predicted_dwell_hours"] is not None and b["xgb_predicted_dwell_hours"] > 0
    assert b["kproto_cluster_id"] in (0, 1, 2)
    assert b["kproto_zone"] in ("FAST", "MEDIUM", "SLOW")
    assert b["kproto_distance"] is not None and b["kproto_distance"] >= 0


def test_predict_compare_endpoint(client):
    r = client.post("/predict/compare", json={**VALID, "shipping_line": "CMAU"})
    assert r.status_code == 200
    b = r.json()
    assert b["regression"]["lightgbm_median_h"] > 0
    assert b["regression"]["xgboost_median_h"] > 0
    assert b["kproto"]["cluster_id"] in (0, 1, 2)
    assert len(b["kproto"]["distances"]) == 3
    assert sum(1 for d in b["kproto"]["distances"] if d["selected"]) == 1
    assert b["slot_recommendation"]["block_id"] != "UNASSIGNED"


def test_recommend_clusters_uses_kproto(client):
    r = client.post(
        "/recommend/clusters",
        json=[
            {
                "container_id": "KP-1",
                "ctr_size": 40,
                "gross_ton": 22.0,
                "ctr_type": "DRY",
                "job_del_doctype": "SPPB",
                "lead_baplie_atb_h": 18.0,
                "shipping_line": "MSKU",
                "predicted_dwell_hours": 32.0,
            }
        ],
    )
    assert r.status_code == 200
    items = r.json()
    assert len(items) == 1
    assert items[0]["cluster_id"] in (0, 1, 2)
    assert items[0]["distance"] is not None and items[0]["distance"] >= 0
    assert "K-Prototypes" in items[0]["rationale"]


def test_predict_compare_handles_unseen_categories(client):
    """Regresi: kategori di luar training XGBoost (mis. LAIN2/RFR/TNK) tidak boleh melempar 500."""
    for extra in (
        {"job_del_doctype": "LAIN2"},
        {"ctr_type": "RFR", "job_del_doctype": "TMBLU"},
        {"ctr_type": "TNK", "job_del_doctype": "BC23"},
    ):
        r = client.post("/predict/compare", json={**VALID, **extra})
        assert r.status_code == 200
        b = r.json()
        assert b["regression"]["xgboost_median_h"] > 0
        assert b["kproto"]["cluster_id"] in (0, 1, 2)


def test_evaluation_summary_endpoint(client):
    r = client.get("/evaluation/summary")
    assert r.status_code == 200
    b = r.json()
    assert b["model_comparison"] is not None
    assert "pre_arrival_strict" in b["model_comparison"]["variants"]
    assert b["kproto"] is not None and len(b["kproto"]["clusters"]) == 3
    assert b["ews"] is not None
    assert b["rehandling"] is not None and len(b["rehandling"]["scenarios"]) >= 3
