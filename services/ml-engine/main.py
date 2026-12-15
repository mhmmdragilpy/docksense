"""Dock-Sense ML Inference Service.

Model nyata (LightGBM quantile + LightGBM/XGBoost median + K-Prototypes) dari artifacts/,
bukan heuristik. Kontrak API dipakai oleh apps/server (Fastify) — lihat docs/API.md.

Jalankan:  uvicorn main:app --host 127.0.0.1 --port 8000 --reload
"""

from __future__ import annotations

import json
import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

import joblib
import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field, field_validator

from train_kproto import ZONE_RULES, predict_kproto_vectorized

ML_ROOT = Path(__file__).resolve().parent
ARTIFACTS = ML_ROOT / "artifacts"

DEFAULT_VARIANT = os.getenv("DOCK_SENSE_VARIANT", "pre_arrival_strict")
VALID_VARIANTS = ("pre_arrival_strict", "pre_arrival", "post_discharge")

# ---------------------------------------------------------------- state (lazy)
_state: dict = {}


def _read_json_optional(filename: str) -> dict | None:
    p = ARTIFACTS / filename
    if not p.exists():
        return None
    return json.loads(p.read_text(encoding="utf-8"))


def load_assets() -> dict:
    if _state:
        return _state

    q_path = ARTIFACTS / f"quantile_{DEFAULT_VARIANT}.joblib"
    triage_path = ARTIFACTS / "triage_config.joblib"
    kproto_path = ARTIFACTS / "kproto.pkl"
    alloc_path = ARTIFACTS / "allocation_config.json"

    missing = [p.name for p in (q_path, triage_path, kproto_path, alloc_path) if not p.exists()]
    if missing:
        raise RuntimeError(
            f"Artifact belum lengkap: {missing}. Jalankan pipeline di services/ml-engine "
            "(etl.py -> train_quantile.py -> train_kproto.py -> triage.py -> allocation.py)."
        )

    quant = joblib.load(q_path)
    _state["quantile"] = quant
    _state["spec"] = quant["spec"]
    _state["models"] = quant["models"]
    _state["quantiles"] = quant["quantiles"]

    # Muat model median LightGBM + XGBoost & lebar interval konformal (train.py)
    _state["conformal"] = quant.get("conformal") or {}
    _state["median_models"] = {}
    _state["xgb_categories"] = {}
    median_model_path = ARTIFACTS / f"{DEFAULT_VARIANT}.joblib"
    if median_model_path.exists():
        med = joblib.load(median_model_path)
        _state["conformal"] = med.get("conformal", {})
        _state["median_models"] = med.get("models", {})
        xgb_m = _state["median_models"].get("xgboost")
        if xgb_m is not None:
            try:
                booster = xgb_m.get_booster()
                _state["xgb_categories"] = {
                    name: arr.to_pylist()
                    for name, arr in booster.get_categories(export_to_arrow=True).to_arrow()
                    if arr is not None
                }
            except Exception:
                _state["xgb_categories"] = {}

    _state["triage"] = joblib.load(triage_path)
    _state["kproto"] = joblib.load(kproto_path)
    _state["alloc"] = json.loads(alloc_path.read_text(encoding="utf-8"))
    _state["card"] = json.loads((ARTIFACTS / "model_card.json").read_text(encoding="utf-8"))
    return _state


def ensure_variant(variant: str | None) -> None:
    """Service ini memuat satu varian saat start; varian lain butuh restart."""
    if variant and variant != DEFAULT_VARIANT:
        raise HTTPException(
            status_code=409,
            detail=f"Service berjalan dengan varian '{DEFAULT_VARIANT}'. "
                   f"Set DOCK_SENSE_VARIANT={variant} lalu restart.",
        )


# ---------------------------------------------------------------- pydantic v2
Category = Literal["DRY", "RFR", "TNK", "O/T", "OVD", "FLT", "UNKNOWN"]
DocType = Literal["SPPB", "BC23", "LAIN2", "BCF26", "PLP", "LELANG", "TMBLU", "NNMITA", "UNKNOWN"]


class DwellPredictRequest(BaseModel):
    container_id: str = Field(..., min_length=1, examples=["MSKU1234567-2021-09-20"])
    ctr_size: int = Field(20, examples=[20, 40])
    gross_ton: float = Field(20.0, gt=0, le=60, examples=[18.5])
    ctr_type: Category = "DRY"
    job_del_doctype: DocType = "SPPB"
    lead_baplie_atb_h: float = Field(22.0, ge=0, le=240)
    baplie_hour: int = Field(9, ge=0, le=23)
    arrival_month: int = Field(9, ge=1, le=12)
    arrival_dow: int = Field(1, ge=0, le=6)
    yard_block: str = "UNKNOWN"
    shipping_line: str = "UNKNOWN"
    discharge_hours: float | None = Field(None, ge=0, le=240)

    @field_validator("ctr_size")
    @classmethod
    def check_size(cls, v: int) -> int:
        if v not in (20, 40, 45):
            raise ValueError("ctr_size harus 20, 40, atau 45")
        return 40 if v == 45 else v


class Interval(BaseModel):
    confidence: int
    low_hours: float
    high_hours: float


class DwellPredictResponse(BaseModel):
    container_id: str
    variant: str
    model_version: str
    predicted_dwell_hours: float
    predicted_dwell_days: float
    quantiles: dict[str, float]
    interval: Interval
    cluster_id: int
    cluster_label: str
    risk: str
    recommended_block: str
    rationale: str
    xgb_predicted_dwell_hours: float | None = None
    lgb_median_dwell_hours: float | None = None
    kproto_cluster_id: int | None = None
    kproto_zone: str | None = None
    kproto_recommended_block: str | None = None
    kproto_distance: float | None = None
    timestamp: str


class BatchPredictRequest(BaseModel):
    containers: list[DwellPredictRequest] = Field(..., min_length=1, max_length=5000)


class BatchPredictResponse(BaseModel):
    total: int
    data: list[DwellPredictResponse]
    latency_ms: float


class ClusterRequestItem(BaseModel):
    container_id: str
    ctr_size: int = 20
    gross_ton: float = 20.0
    ctr_type: Category = "DRY"
    job_del_doctype: DocType = "SPPB"
    lead_baplie_atb_h: float = 22.0
    shipping_line: str = "UNKNOWN"
    predicted_dwell_hours: float = Field(..., gt=0)


class ClusterResponseItem(BaseModel):
    container_id: str
    cluster_id: int
    cluster_label: str
    recommended_block: str
    distance: float | None = None
    rationale: str


class AllocateRequest(BaseModel):
    containers: list[DwellPredictRequest] = Field(..., min_length=1, max_length=5000)


class SlotAssignment(BaseModel):
    container_id: str
    block_id: str
    bay: int
    row: int
    tier: int
    label: str
    risk: str
    rationale: str


class AllocateResponse(BaseModel):
    assignments: list[SlotAssignment]
    occupancy: list[dict]
    notes: list[str]


# ---------------------------------------------------------------- helpers
def _frame(items: list[DwellPredictRequest], spec) -> pd.DataFrame:
    rows = []
    for it in items:
        rows.append({
            "ctr_size": float(it.ctr_size),
            "gross_ton": float(it.gross_ton),
            "lead_baplie_atb_h": float(it.lead_baplie_atb_h),
            "baplie_hour": float(it.baplie_hour),
            "arrival_month": float(it.arrival_month),
            "arrival_dow": float(it.arrival_dow),
            "discharge_hours": float(it.discharge_hours) if it.discharge_hours is not None else np.nan,
            "ctr_type": it.ctr_type,
            "job_del_doctype": it.job_del_doctype,
            "yard_block": it.yard_block,
        })
    df = pd.DataFrame(rows)
    missing = [c for c in spec.columns if c not in df.columns]
    if missing:
        raise HTTPException(422, f"Fitur belum didukung varian ini: {missing}")
    out = df[spec.columns].copy()
    for c in spec.categorical:
        out[c] = out[c].astype("category")
    for c in spec.numeric:
        out[c] = out[c].astype("float64")
    return out


def _predict_quantiles(X: pd.DataFrame) -> np.ndarray:
    preds = np.vstack([_state["models"][q].predict(X) for q in sorted(_state["models"])])
    return np.maximum.accumulate(preds, axis=0)  # enforce monotonicity


def _predict_median_pair(X: pd.DataFrame) -> tuple[np.ndarray | None, np.ndarray | None]:
    med = _state.get("median_models") or {}
    lgb_m = med.get("lightgbm")
    xgb_m = med.get("xgboost")
    lgb_p = np.clip(lgb_m.predict(X), 0.5, None) if lgb_m is not None else None
    xgb_p = None
    if xgb_m is not None:
        xgb_cats = _state.get("xgb_categories") or {}
        if xgb_cats:
            X_xgb = X.copy()
            for col, known in xgb_cats.items():
                if col in X_xgb.columns:
                    # Kategori tak dikenal saat training (mis. LAIN2/RFR/TNK) -> NaN agar ditangani cabang default XGBoost
                    X_xgb[col] = pd.Categorical(X_xgb[col].astype(str), categories=known)
            xgb_p = np.clip(xgb_m.predict(X_xgb), 0.5, None)
        else:
            xgb_p = np.clip(xgb_m.predict(X), 0.5, None)
    return lgb_p, xgb_p


def _normalize_line(raw: str | None, top_lines: list[str]) -> str:
    s = (raw or "UNKNOWN").strip().upper()
    if s in top_lines:
        return s
    # Prefix 4 huruf nomor kontainer (mis. MSKU1234567 -> MSKU) bila cocok
    if len(s) >= 4 and s[:4] in top_lines:
        return s[:4]
    return "OTHER"


def _predict_kproto_batch(
    items: list[DwellPredictRequest] | list[ClusterRequestItem],
    p50_arr: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray] | None:
    kp = _state.get("kproto") or {}
    if "centroids_num_scaled" not in kp:
        return None
    top_lines = kp.get("top_shipping_lines") or []
    num_raw = np.array(
        [
            [
                float(p50_arr[i]),
                float(it.gross_ton),
                float(it.ctr_size),
                float(it.lead_baplie_atb_h),
            ]
            for i, it in enumerate(items)
        ],
        dtype="float64",
    )
    cat_raw = np.array(
        [
            [
                _normalize_line(
                    getattr(it, "shipping_line", None) or getattr(it, "container_id", None),
                    top_lines,
                ),
                str(it.job_del_doctype),
            ]
            for it in items
        ],
        dtype=object,
    )
    return predict_kproto_vectorized(kp, num_raw, cat_raw)


def _classify(p25, p50, p75, p90):
    th = _state["triage"]["thresholds"]
    slow_floor = th.get("slow_median_min_h") or th["slow_q50_h"]
    if p50 > slow_floor:
        label, cid = "SLOW", 2
        risk = "HIGH" if p90 > th["slow_q90_h"] * 1.5 else "MEDIUM"
    elif p50 > th["fast_q50_h"]:
        label, cid = "MEDIUM", 1
        risk = "HIGH" if p90 > th["slow_q90_h"] else "MEDIUM"
    else:
        label, cid = "FAST", 0
        risk = "LOW" if p90 <= th["slow_q50_h"] else "MEDIUM"
    return label, cid, risk


def _recommend_block(label: str, ctr_type: str) -> str:
    blocks = _state["alloc"]["blocks"]
    hazard = ctr_type in ("TNK", "FLT")
    reefer = ctr_type == "RFR"
    cands = [
        b
        for b in blocks
        if (b["allows_hazard"] if hazard else b["allows_reefer"] if reefer else not b["allows_hazard"])
    ]
    if not cands:
        return "UNASSIGNED"
    key = (
        (lambda b: b["gate_priority"])
        if label == "FAST"
        else (lambda b: -b["gate_priority"])
        if label == "SLOW"
        else (lambda b: abs(b["gate_priority"] - 5.5))
    )
    return sorted(cands, key=key)[0]["block_id"]


def _rationale(label: str, median: float, p90: float) -> str:
    if label == "FAST":
        return f"Fast-moving (median {median:.0f}h, p90 {p90:.0f}h): tier atas & bay dekat gate."
    if label == "MEDIUM":
        return f"Medium-moving (median {median:.0f}h): blok tengah, tier menengah."
    return f"Long-dwell (median {median:.0f}h, p90 {p90:.0f}h): blok penyangga, tier dasar."


def _build_response(
    item: DwellPredictRequest,
    p25,
    p50,
    p75,
    p90,
    *,
    xgb_h: float | None = None,
    lgb_med_h: float | None = None,
    kp_id: int | None = None,
    kp_zone: str | None = None,
    kp_dist: float | None = None,
) -> DwellPredictResponse:
    label, cid, risk = _classify(p25, p50, p75, p90)
    conformal = _state.get("conformal") or {}
    width = conformal.get("90") or conformal.get(90)
    width = float(width) if width is not None else max(float(p75) - float(p25), 12.0)
    low = max(float(p25), 0.5)
    high = max(float(p50) + width, float(p90))
    return DwellPredictResponse(
        container_id=item.container_id,
        variant=DEFAULT_VARIANT,
        model_version=f"{_state['card']['data_window']['start']}/{DEFAULT_VARIANT}",
        predicted_dwell_hours=round(float(p50), 2),
        predicted_dwell_days=round(float(p50) / 24, 2),
        quantiles={
            f"q{int(q * 100)}": round(float(v), 2)
            for q, v in zip(sorted(_state["models"]), (p25, p50, p75, p90))
        },
        interval=Interval(confidence=90, low_hours=round(low, 2), high_hours=round(high, 2)),
        cluster_id=cid,
        cluster_label=label,
        risk=risk,
        recommended_block=_recommend_block(label, item.ctr_type),
        rationale=_rationale(label, float(p50), float(p90)),
        xgb_predicted_dwell_hours=round(float(xgb_h), 2) if xgb_h is not None else None,
        lgb_median_dwell_hours=round(float(lgb_med_h), 2) if lgb_med_h is not None else None,
        kproto_cluster_id=int(kp_id) if kp_id is not None else None,
        kproto_zone=kp_zone,
        kproto_recommended_block=_recommend_block(kp_zone, item.ctr_type) if kp_zone else None,
        kproto_distance=round(float(kp_dist), 4) if kp_dist is not None else None,
        timestamp=datetime.now(timezone.utc).isoformat(),
    )


# ---------------------------------------------------------------- app
@asynccontextmanager
async def lifespan(_: FastAPI):
    load_assets()
    yield
    _state.clear()


app = FastAPI(
    title="Dock-Sense ML Engine",
    description=(
        "Inferensi dwell time (LightGBM quantile q25/50/75/90 + XGBoost pembanding) "
        "dan klasterisasi K-Prototypes untuk rekomendasi zonasi & blok yard."
    ),
    version="2.1.0",
    lifespan=lifespan,
)


@app.get("/health")
def health() -> dict:
    s = load_assets()
    return {
        "status": "ok",
        "service": "docksense-ml-engine",
        "variant": DEFAULT_VARIANT,
        "quantiles": [float(q) for q in s["quantiles"]],
        "triage_thresholds": s["triage"]["thresholds"],
        "kproto_ready": "centroids_num_scaled" in (s.get("kproto") or {}),
        "xgboost_ready": "xgboost" in (s.get("median_models") or {}),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/v1/models")
def v1_models() -> dict:
    """Alias kompatibilitas klien bergaya OpenAI yang mem-probe /v1/models."""
    return {"object": "list", "data": [{"id": f"docksense-dwell-{DEFAULT_VARIANT}", "object": "model"}]}


@app.get("/model-info")
def model_info() -> dict:
    load_assets()
    card = _state["card"]
    kp = _state["kproto"]
    return {
        "variant": DEFAULT_VARIANT,
        "features": _state["spec"].columns,
        "data_window": card["data_window"],
        "metrics": card["variants"][DEFAULT_VARIANT]["metrics"],
        "conformal": card["variants"][DEFAULT_VARIANT]["conformal"],
        "empirical_coverage_pct": card["variants"][DEFAULT_VARIANT].get("empirical_coverage_pct", {}),
        "kproto": {
            "best_k": kp["k"],
            "silhouette": kp["silhouette"],
            "gamma": round(float(kp.get("gamma", 0.0)), 4),
            "features_numeric": kp["num_cols"],
            "features_categorical": kp["cat_cols"],
            "clusters": kp.get("cluster_descriptions", []),
        },
    }


@app.get("/evaluation/summary")
def evaluation_summary() -> dict:
    """Ringkasan lengkap seluruh pilar evaluasi Proposal (§3.6.1 Regresi, §3.6.2 EWS, §3.6.3 K-Prototypes)."""
    load_assets()
    return {
        "variant": DEFAULT_VARIANT,
        "model_comparison": _read_json_optional("model_comparison.json"),
        "kproto": _read_json_optional("kproto_report.json"),
        "ews": _read_json_optional("ews_eval.json"),
        "rehandling": _read_json_optional("benchmark_rehandling.json"),
        "triage": _read_json_optional("triage_report.json"),
    }


@app.post("/predict/dwell-time", response_model=DwellPredictResponse)
def predict_dwell_time(req: DwellPredictRequest) -> DwellPredictResponse:
    load_assets()
    X = _frame([req], _state["spec"])
    p = _predict_quantiles(X)
    lgb_m, xgb_m = _predict_median_pair(X)
    kp_res = _predict_kproto_batch([req], p[1, :])
    kp_id = int(kp_res[0][0]) if kp_res is not None else None
    kp_zone = _state["kproto"]["operational_labels"][kp_id] if kp_id is not None else None
    kp_dist = float(kp_res[1][0, kp_id]) if kp_res is not None and kp_id is not None else None
    return _build_response(
        req,
        p[0, 0],
        p[1, 0],
        p[2, 0],
        p[3, 0],
        xgb_h=float(xgb_m[0]) if xgb_m is not None else None,
        lgb_med_h=float(lgb_m[0]) if lgb_m is not None else None,
        kp_id=kp_id,
        kp_zone=kp_zone,
        kp_dist=kp_dist,
    )


@app.post("/predict/compare")
def predict_compare(req: DwellPredictRequest) -> dict:
    """Perbandingan live 1 kontainer: LightGBM vs XGBoost -> K-Prototypes (Pers. 2.8) -> Alokasi Slot."""
    from allocation import DEFAULT_BLOCKS, YardAllocator
    from triage import TriageResult

    load_assets()
    X = _frame([req], _state["spec"])
    p = _predict_quantiles(X)
    p25, p50, p75, p90 = (float(p[0, 0]), float(p[1, 0]), float(p[2, 0]), float(p[3, 0]))
    lgb_m, xgb_m = _predict_median_pair(X)
    lgb_med_h = round(float(lgb_m[0]), 2) if lgb_m is not None else round(p50, 2)
    xgb_med_h = round(float(xgb_m[0]), 2) if xgb_m is not None else None
    ens_med_h = round((lgb_med_h + xgb_med_h) / 2.0, 2) if xgb_med_h is not None else lgb_med_h

    triage_label, triage_cid, risk = _classify(p25, p50, p75, p90)
    conformal = _state.get("conformal") or {}
    width = float(conformal.get("90") or conformal.get(90) or max(p75 - p25, 12.0))
    ci_low = round(max(p25, 0.5), 2)
    ci_high = round(max(p50 + width, p90), 2)

    # K-Prototypes live dengan rincian jarak per klaster (Persamaan 2.8)
    kp = _state["kproto"]
    kp_res = _predict_kproto_batch([req], np.array([p50], dtype="float64"))
    kp_block = None
    kproto_out = None
    if kp_res is not None:
        op_ids, d_tot, d_eucl, d_ham_w = kp_res
        chosen_id = int(op_ids[0])
        chosen_zone = kp["operational_labels"][chosen_id]
        kp_block = _recommend_block(chosen_zone, req.ctr_type)
        rule = ZONE_RULES.get(chosen_zone, ZONE_RULES["MEDIUM"])
        descs = {int(d["cluster"]): d for d in kp.get("cluster_descriptions", [])}
        distances = []
        for cid in range(int(kp["k"])):
            zone = kp["operational_labels"][cid]
            d = descs.get(cid, {})
            distances.append({
                "cluster": cid,
                "zone": zone,
                "zone_label": ZONE_RULES.get(zone, ZONE_RULES["MEDIUM"])["zone_label"],
                "distance_total": round(float(d_tot[0, cid]), 4),
                "distance_euclidean": round(float(d_eucl[0, cid]), 4),
                "distance_hamming_weighted": round(float(d_ham_w[0, cid]), 4),
                "selected": cid == chosen_id,
                "prototype_dwell_h": d.get("predicted_dwell_median_h"),
                "prototype_weight_ton": d.get("gross_ton_median"),
                "prototype_size_mode": d.get("ctr_size_mode"),
                "prototype_doctype": d.get("top_doctype"),
                "prototype_shipping_line": d.get("top_shipping_line"),
            })
        kproto_out = {
            "cluster_id": chosen_id,
            "zone": chosen_zone,
            "zone_label": rule["zone_label"],
            "gamma": round(float(kp.get("gamma", 0.0)), 4),
            "recommended_block": kp_block,
            "recommended_blocks": rule["recommended_blocks"],
            "stacking_rule": rule["stacking_rule"],
            "distances": distances,
        }

    # Simulasikan penempatan slot yard berbasis zona K-Prototypes
    alloc_label = kproto_out["zone"] if kproto_out else triage_label
    alloc_cid = kproto_out["cluster_id"] if kproto_out else triage_cid
    alloc = YardAllocator(DEFAULT_BLOCKS)
    pl = alloc.place(
        {
            "container_id": req.container_id,
            "ctr_size": req.ctr_size,
            "ctr_type": req.ctr_type,
            "gross_ton": req.gross_ton,
        },
        TriageResult(
            label=alloc_label,
            cluster_id=alloc_cid,
            p25_h=p25,
            median_h=p50,
            p75_h=p75,
            p90_h=p90,
            risk=risk,
            rationale=_rationale(alloc_label, p50, p90),
        ),
    )

    return {
        "container_id": req.container_id,
        "variant": DEFAULT_VARIANT,
        "input": req.model_dump(),
        "regression": {
            "lightgbm_quantile": {
                "q25_h": round(p25, 2),
                "q50_h": round(p50, 2),
                "q75_h": round(p75, 2),
                "q90_h": round(p90, 2),
                "interval_90": {"low_hours": ci_low, "high_hours": ci_high},
            },
            "lightgbm_median_h": lgb_med_h,
            "xgboost_median_h": xgb_med_h,
            "ensemble_lgb_xgb_h": ens_med_h,
            "delta_lgb_minus_xgb_h": round(lgb_med_h - xgb_med_h, 2) if xgb_med_h is not None else None,
            "triage_label": triage_label,
            "risk": risk,
        },
        "kproto": kproto_out,
        "slot_recommendation": {
            "block_id": pl.block_id,
            "bay": pl.bay,
            "row": pl.row,
            "tier": pl.tier,
            "label": pl.label,
            "rationale": pl.rationale,
        },
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.post("/predict/batch", response_model=BatchPredictResponse)
def predict_batch(req: BatchPredictRequest) -> BatchPredictResponse:
    import time

    load_assets()
    t0 = time.perf_counter()
    X = _frame(req.containers, _state["spec"])
    p = _predict_quantiles(X)
    lgb_m, xgb_m = _predict_median_pair(X)
    kp_res = _predict_kproto_batch(req.containers, p[1, :])
    op_map = _state["kproto"]["operational_labels"]

    data = []
    for i, it in enumerate(req.containers):
        kp_id = int(kp_res[0][i]) if kp_res is not None else None
        kp_zone = op_map[kp_id] if kp_id is not None else None
        kp_dist = float(kp_res[1][i, kp_id]) if kp_res is not None and kp_id is not None else None
        data.append(
            _build_response(
                it,
                p[0, i],
                p[1, i],
                p[2, i],
                p[3, i],
                xgb_h=float(xgb_m[i]) if xgb_m is not None else None,
                lgb_med_h=float(lgb_m[i]) if lgb_m is not None else None,
                kp_id=kp_id,
                kp_zone=kp_zone,
                kp_dist=kp_dist,
            )
        )
    return BatchPredictResponse(
        total=len(data),
        data=data,
        latency_ms=round((time.perf_counter() - t0) * 1000, 2),
    )


@app.post("/recommend/clusters", response_model=list[ClusterResponseItem])
def recommend_clusters(items: list[ClusterRequestItem]) -> list[ClusterResponseItem]:
    """Klasterisasi live memakai model K-Prototypes terlatih (Persamaan 2.8)."""
    load_assets()
    p50_arr = np.array([it.predicted_dwell_hours for it in items], dtype="float64")
    kp_res = _predict_kproto_batch(items, p50_arr)
    op_map = _state["kproto"]["operational_labels"]
    out = []
    for i, it in enumerate(items):
        if kp_res is not None:
            cid = int(kp_res[0][i])
            label = op_map[cid]
            dist = round(float(kp_res[1][i, cid]), 4)
            rule = ZONE_RULES.get(label, ZONE_RULES["MEDIUM"])
            rationale = f"K-Prototypes Klaster {cid} ({rule['zone_label']}, d={dist:.2f}): {rule['stacking_rule']}"
        else:
            label, cid, _ = _classify(
                it.predicted_dwell_hours * 0.7,
                it.predicted_dwell_hours,
                it.predicted_dwell_hours * 1.6,
                it.predicted_dwell_hours * 2.0,
            )
            dist = None
            rationale = _rationale(label, it.predicted_dwell_hours, it.predicted_dwell_hours * 2.0)
        out.append(
            ClusterResponseItem(
                container_id=it.container_id,
                cluster_id=cid,
                cluster_label=label,
                recommended_block=_recommend_block(label, it.ctr_type),
                distance=dist,
                rationale=rationale,
            )
        )
    return out


@app.post("/allocate", response_model=AllocateResponse)
def allocate(req: AllocateRequest) -> AllocateResponse:
    from allocation import DEFAULT_BLOCKS, YardAllocator
    from triage import TriageResult

    load_assets()
    X = _frame(req.containers, _state["spec"])
    p = _predict_quantiles(X)

    alloc = YardAllocator(DEFAULT_BLOCKS)
    assignments = []
    for i, it in enumerate(req.containers):
        p25_, p50_, p75_, p90_ = (float(p[0, i]), float(p[1, i]), float(p[2, i]), float(p[3, i]))
        label, cid, risk = _classify(p25_, p50_, p75_, p90_)
        tri = TriageResult(
            label=label,
            cluster_id=cid,
            p25_h=p25_,
            median_h=p50_,
            p75_h=p75_,
            p90_h=p90_,
            risk=risk,
            rationale=_rationale(label, p50_, p90_),
        )
        pl = alloc.place(
            {
                "container_id": it.container_id,
                "ctr_size": it.ctr_size,
                "ctr_type": it.ctr_type,
                "gross_ton": it.gross_ton,
            },
            tri,
        )
        assignments.append(
            SlotAssignment(
                container_id=pl.container_id,
                block_id=pl.block_id,
                bay=pl.bay,
                row=pl.row,
                tier=pl.tier,
                label=pl.label,
                risk=pl.risk,
                rationale=pl.rationale,
            )
        )

    return AllocateResponse(
        assignments=assignments,
        occupancy=alloc.snapshot(),
        notes=alloc.warnings[:50],
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
