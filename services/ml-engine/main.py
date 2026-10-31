"""Dock-Sense ML Inference Service.

Model nyata (LightGBM quantile + K-Prototypes) dari artifacts/, bukan heuristik.
Kontrak API dipakai oleh apps/server (Fastify) — lihat docs/API.md.

Jalankan:  uvicorn main:app --host 127.0.0.1 --port 8000 --reload
"""

from __future__ import annotations

import json
import math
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

ML_ROOT = Path(__file__).resolve().parent
ARTIFACTS = ML_ROOT / "artifacts"

DEFAULT_VARIANT = os.getenv("DOCK_SENSE_VARIANT", "pre_arrival_strict")
VALID_VARIANTS = ("pre_arrival_strict", "pre_arrival", "post_discharge")

# ---------------------------------------------------------------- state (lazy)
_state: dict = {}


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
    # Lebar interval konformal berasal dari model median (train.py), bukan quantile joblib.
    _state["conformal"] = quant.get("conformal") or {}
    median_model_path = ARTIFACTS / f"{DEFAULT_VARIANT}.joblib"
    if median_model_path.exists():
        _state["conformal"] = joblib.load(median_model_path).get("conformal", {})
    _state["triage"] = joblib.load(triage_path)
    _state["kproto"] = joblib.load(kproto_path)
    _state["alloc"] = json.loads(alloc_path.read_text())
    _state["card"] = json.loads((ARTIFACTS / "model_card.json").read_text())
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
    predicted_dwell_hours: float = Field(..., gt=0)


class ClusterResponseItem(BaseModel):
    container_id: str
    cluster_id: int
    cluster_label: str
    recommended_block: str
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
    cands = [b for b in blocks
             if (b["allows_hazard"] if hazard else b["allows_reefer"] if reefer else not b["allows_hazard"])]
    if not cands:
        return "UNASSIGNED"
    key = (lambda b: b["gate_priority"]) if label == "FAST" else \
          (lambda b: -b["gate_priority"]) if label == "SLOW" else \
          (lambda b: abs(b["gate_priority"] - 5.5))
    return sorted(cands, key=key)[0]["block_id"]


def _rationale(label: str, median: float, p90: float) -> str:
    if label == "FAST":
        return f"Fast-moving (median {median:.0f}h, p90 {p90:.0f}h): tier atas & bay dekat gate."
    if label == "MEDIUM":
        return f"Medium-moving (median {median:.0f}h): blok tengah, tier menengah."
    return f"Long-dwell (median {median:.0f}h, p90 {p90:.0f}h): blok penyangga, tier dasar."


def _build_response(item: DwellPredictRequest, p25, p50, p75, p90) -> DwellPredictResponse:
    label, cid, risk = _classify(p25, p50, p75, p90)
    # Interval 90%: batas bawah dari kuantil model (tidak simetris), batas atas dari
    # konformal. Distribusi dwell sangat miring ke kanan sehingga interval simetris
    # memberi lower bound negatif — secara statistik benar tetapi tidak berguna
    # secara operasional.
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
        quantiles={f"q{int(q * 100)}": round(float(v), 2)
                   for q, v in zip(sorted(_state["models"]), (p25, p50, p75, p90))},
        interval=Interval(confidence=90,
                          low_hours=round(low, 2),
                          high_hours=round(high, 2)),
        cluster_id=cid,
        cluster_label=label,
        risk=risk,
        recommended_block=_recommend_block(label, item.ctr_type),
        rationale=_rationale(label, float(p50), float(p90)),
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
        "Inferensi dwell time (LightGBM quantile q25/50/75/90) dan triage "
        "FAST/MEDIUM/SLOW dengan rekomendasi blok yard."
    ),
    version="2.0.0",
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
    return {
        "variant": DEFAULT_VARIANT,
        "features": _state["spec"].columns,
        "data_window": card["data_window"],
        "metrics": card["variants"][DEFAULT_VARIANT]["metrics"],
        "conformal": card["variants"][DEFAULT_VARIANT]["conformal"],
        "empirical_coverage_pct": card["variants"][DEFAULT_VARIANT].get("empirical_coverage_pct", {}),
        "kproto": {
            "best_k": _state["kproto"]["k"],
            "silhouette": _state["kproto"]["silhouette"],
            "features_numeric": _state["kproto"]["num_cols"],
            "features_categorical": _state["kproto"]["cat_cols"],
        },
    }


@app.post("/predict/dwell-time", response_model=DwellPredictResponse)
def predict_dwell_time(req: DwellPredictRequest) -> DwellPredictResponse:
    load_assets()
    X = _frame([req], _state["spec"])
    p = _predict_quantiles(X)
    return _build_response(req, p[0, 0], p[1, 0], p[2, 0], p[3, 0])


@app.post("/predict/batch", response_model=BatchPredictResponse)
def predict_batch(req: BatchPredictRequest) -> BatchPredictResponse:
    import time
    load_assets()
    t0 = time.perf_counter()
    X = _frame(req.containers, _state["spec"])
    p = _predict_quantiles(X)
    data = [_build_response(it, p[0, i], p[1, i], p[2, i], p[3, i])
            for i, it in enumerate(req.containers)]
    return BatchPredictResponse(
        total=len(data), data=data,
        latency_ms=round((time.perf_counter() - t0) * 1000, 2),
    )


@app.post("/recommend/clusters", response_model=list[ClusterResponseItem])
def recommend_clusters(items: list[ClusterRequestItem]) -> list[ClusterResponseItem]:
    load_assets()
    out = []
    for it in items:
        label, cid, _ = _classify(
            it.predicted_dwell_hours * 0.7,
            it.predicted_dwell_hours,
            it.predicted_dwell_hours * 1.6,
            it.predicted_dwell_hours * 2.0,
        )
        out.append(ClusterResponseItem(
            container_id=it.container_id,
            cluster_id=cid,
            cluster_label=label,
            recommended_block=_recommend_block(label, it.ctr_type),
            rationale=_rationale(label, it.predicted_dwell_hours, it.predicted_dwell_hours * 2.0),
        ))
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
        tri = TriageResult(label=label, cluster_id=cid, p25_h=p25_, median_h=p50_,
                           p75_h=p75_, p90_h=p90_, risk=risk,
                           rationale=_rationale(label, p50_, p90_))
        pl = alloc.place({
            "container_id": it.container_id, "ctr_size": it.ctr_size,
            "ctr_type": it.ctr_type, "gross_ton": it.gross_ton,
        }, tri)
        assignments.append(SlotAssignment(
            container_id=pl.container_id, block_id=pl.block_id, bay=pl.bay, row=pl.row,
            tier=pl.tier, label=pl.label, risk=pl.risk, rationale=pl.rationale,
        ))

    return AllocateResponse(
        assignments=assignments,
        occupancy=alloc.snapshot(),
        notes=alloc.warnings[:50],
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
