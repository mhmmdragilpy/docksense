<div align="center">

<img src="docs/assets/docksense-mark.svg" alt="Dock-Sense Logo" width="84" height="84" />

# Dock-Sense

### Predictive Port Intelligence & ISO 668 3D Container Yard Decision Support

[![React](https://img.shields.io/badge/React-19.3-090e18?style=flat-square&logo=react&logoColor=61DAFB)](apps/web)
[![Vite](https://img.shields.io/badge/Vite-8.4-090e18?style=flat-square&logo=vite&logoColor=646CFF)](apps/web)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3-090e18?style=flat-square&logo=tailwindcss&logoColor=38BDF8)](apps/web)
[![Fastify](https://img.shields.io/badge/Fastify-5.12-090e18?style=flat-square&logo=fastify&logoColor=ffffff)](apps/server)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python_3.12-090e18?style=flat-square&logo=fastapi&logoColor=2dd4bf)](services/ml-engine)
[![LightGBM](https://img.shields.io/badge/ML-LightGBM_%7C_XGBoost_%7C_K--Prototypes-090e18?style=flat-square&logo=scikitlearn&logoColor=f59e0b)](services/ml-engine)
[![ISO 668](https://img.shields.io/badge/Safety-ISO_668%3A2020_Compliant-0d9488?style=flat-square)](#3-experiment-b--online-3d-multi-scale-simulation--iso-668-audit)

**Three-tier web platform combining leak-free pre-arrival dwell-time forecasting, mixed-data K-Prototypes yard zoning, 3-tier congestion early warning with persistent overflow queues, and an adaptive 60 FPS WebGL 3D Digital Twin.**

[Key Highlights](#key-highlights) • [Visual Showcase](#visual-showcase) • [Architecture](#architecture) • [Empirical Benchmarks](#empirical-benchmarks) • [Quick Start](#quick-start) • [API & Verification](#verification--testing)

<br />

<img src="docs/assets/ui_workflow_compare.png" alt="Dock-Sense 3D Digital Twin Multi-Scale Simulation (3,431 Containers, 0 ISO 668 Violations)" width="100%" />

</div>

---

## Overview

Import container terminals frequently suffer from high dwell-time variability, yard congestion, and unproductive RTG crane **re-handling** caused by manual First-In, First-Out (FIFO) stacking without exit-time visibility.

**Dock-Sense** bridges machine learning forecasting with operational yard safety in a single interactive console trained and validated on **952,069 real terminal event logs** (`52,241` stabilized DRY 20ft/40ft containers):

- **Pre-Arrival Dwell-Time Forecasting:** Compares **LightGBM** and **XGBoost** on 8 strict pre-arrival BAPLIE manifest features (zero data leakage), extended with monotone quantile regression (`q25`, `q50`, `q75`, `q90`) and 5-fold out-of-fold **Conformal Prediction** intervals.
- **Dwell-Guided K-Prototypes Zoning:** Fuses predicted dwell time with physical and categorical attributes (`k = 3`, $\gamma = 0.525$) to separate containers into **Fast (`C0`)**, **Medium (`C1`)**, and **Slow (`C2`)** yard zones.
- **ISO 668:2020 Structural Safety Gate:** Enforces homogeneous vertical columns (`20ft` / `40ft`) with an empty-stack reservation guard so `40ft` containers are never stacked over `20ft` corner castings (`0` cross-size violations across all scenarios).
- **3-Tier Reactive EWS + Persistent `QUEUED` Overflow:** Separates physically stacked containers (`STACKED`) from incoming/queued waves to prevent TEU double-counting, tracks `WARNING` (75%), `CRITICAL` (85%), and `OVERFLOW` (>100%) alerts with auto-resolution, and supports one-click queue dispatch when slots open.
- **Adaptive Hybrid 3D Digital Twin (WebGL):** Combines *Hero-LOD* inspection meshes with `InstancedMesh` batching for smooth 60 FPS rendering from `50` up to `3,477` containers across 10 calibrated blocks (`I, J, K, L, M, O, P, N, Z, YY`).

---

## Key Highlights

| Capability | Verified Outcome |
|---|---|
| **Quantile Dwell Forecasting (`q50`)** | **25.05 h MAE** (Spearman $\rho = 0.6084$), outperforming Baseline Median (`34.31 h`) and XGBoost (`26.76 h`, Wilcoxon $p = 4.54 \times 10^{-85}$) |
| **Uncertainty & Tail Risk** | **90.04%** empirical coverage at 90% Conformal target (`±61.34 h`); **87.67%** recall for long-dwell containers (`q90 > 96 h`) |
| **K-Prototypes Ablation Gain** | Adding `predicted_dwell_h` widens inter-zone median separation **4.56×** (`11.02 h → 50.27 h`) and lifts rank correlation **3.02×** |
| **Re-handling Reduction** | **−9.95% to −22.12%** in 5-window offline DES (Exp. A); up to **−34.5%** in online 3D 10-block scale (`3,477` units, Exp. B) |
| **ISO 668 Safety Compliance** | **7 / 7 scenarios PASS** — `0` mixed 40ft/20ft vertical stack violations across Manual FIFO, XGBoost, LightGBM, and persisted DB slots |
| **Inference & Load Throughput** | **~0.13 ms/container** ML inference; **5,000-container** manifest ingestion completed in **5.0 s** (`18/18` pytest + `9/9` Playwright PASS) |

---

## Visual Showcase

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/ui_dashboard.png" alt="Shift Dashboard — 10 Calibrated Yard Blocks" />
      <br />
      <strong>Shift Dashboard (10 Calibrated Blocks)</strong> — Live occupancy across 5,592 TEU, Fast/Medium/Slow distribution, active EWS status, and 4-step demo tour bar.
    </td>
    <td width="50%">
      <img src="docs/assets/ui_yard.png" alt="ISO 668 3D Yard Digital Twin and BIC Inspector" />
      <br />
      <strong>Digital Twin 3D Yard & BIC Search (<code>Ctrl+K</code>)</strong> — Interactive block inspection, cross-block container lookup, upper blocker detection, and lifecycle quantiles.
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/assets/ui_workflow_compare.png" alt="Online 3D Multi-Scale Simulator Comparing Manual FIFO, XGBoost, and LightGBM" />
      <br />
      <strong>Online 3D Simulation (50–3,477 Units)</strong> — Side-by-side step-by-step stacking playback comparing Manual FIFO, XGBoost, and LightGBM + K-Prototypes with live ISO 668 audit.
    </td>
    <td width="50%">
      <img src="docs/assets/ui_analytics_simulator.png" alt="Live Inference Simulator with RTG Spreader and K-Prototypes Distance Breakdown" />
      <br />
      <strong>Live ML Inference Simulator</strong> — Single-container what-if workbench showing LightGBM vs. XGBoost forecasts, K-Prototypes distance breakdown, and animated RTG spreader placement.
    </td>
  </tr>
</table>

---

## Architecture

Dock-Sense follows a strict **three-tier architecture** separating interactive 3D visualization, operational orchestration/persistence, and Python ML inference:

```mermaid
flowchart LR
    subgraph T1["Tier 1 · Presentation (:3000)"]
        WEB["React 19 + Vite 8 + Tailwind v4<br/>6 Operational Pages · Adaptive Hybrid 3D WebGL (60 FPS)"]
    end

    subgraph T2["Tier 2 · Application"]
        API["Core API · Fastify 5 (:4000)<br/>Zod v4 Validation · ISO 668 Planner<br/>3-Tier EWS Engine · QUEUED Dispatch"]
        ML["ML Engine · FastAPI (:8000)<br/>LightGBM Quantile (q25..q90) · XGBoost<br/>Conformal Calibration · K-Prototypes (~0.13 ms/unit)"]
    end

    subgraph T3["Tier 3 · Data & Artifacts"]
        DB[("SQLite WAL + Drizzle ORM<br/>yard_blocks · containers · early_warning_alerts")]
        ART[("Model Artifacts & Presets<br/>quantile_*.joblib · kproto.pkl · 5 Real Presets")]
    end

    WEB -- "REST JSON" --> API
    API -- "Batch / Single Predict" --> ML
    API --> DB
    ML --> ART
```

### Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend (`apps/web`)** | React 19.3, Vite 8.4, TypeScript 7.0, Tailwind CSS 4.3 (`@theme` OKLCH tokens), Three.js / React Three Fiber, TanStack Query, Recharts, Lucide Icons |
| **Core Server (`apps/server`)** | Fastify 5.12, Zod 4.6, Drizzle ORM 0.45, LibSQL / SQLite (WAL mode) |
| **ML Service (`services/ml-engine`)** | Python 3.12, FastAPI, Uvicorn, LightGBM, XGBoost, scikit-learn, kmodes, SHAP, Pandas, NumPy |

> [!IMPORTANT]
> **Anti-Data-Leakage Firewall:** Audit of the source event log revealed that `40%` of `CUSTOMS_DEL` and `62%` of `TRUCK_OUT` entries reflect pre-booked dates preceding physical yard operations, while `STACK` events omit actual `YARD_BLOCK`. Production inference enforces a strict 8-feature **pre-arrival BAPLIE** contract (`ctr_size`, `gross_ton`, `lead_baplie_atb_h`, `baplie_hour`, `arrival_month`, `arrival_dow`, `ctr_type`, `job_del_doctype`) and quarantines future timestamps solely for post-hoc evaluation.

---

## Empirical Benchmarks

All metrics are reproducible from serialized artifacts in [`services/ml-engine/artifacts/`](services/ml-engine/artifacts/) and documented in [`services/ml-engine/RESULTS.md`](services/ml-engine/RESULTS.md).

### 1. Pre-Arrival Dwell-Time Regression (`n_train = 41,793`, `n_test = 10,448`)

| Model (8 Strict BAPLIE Features) | Test MAE (h) | Test RMSE (h) | WAPE (%) | Spearman ρ | Within ±24 h | 5-Fold CV MAE |
|---|---:|---:|---:|---:|---:|---:|
| Baseline Median | 34.31 | 47.46 | 60.49 | — | 46.23% | — |
| Ridge Regression (L2) | 34.92 | 45.20 | 61.56 | 0.2159 | 39.40% | 34.94 ± 0.26 |
| Random Forest (100 trees) | 27.42 | 37.31 | 48.34 | 0.5957 | 56.40% | 28.11 ± 0.18 |
| XGBoost (L1 Tuned) | 26.76 | 39.37 | 47.17 | 0.5752 | 62.44% | 27.09 ± 0.24 |
| HistGradientBoosting | 26.35 | 40.17 | 46.44 | 0.5676 | 64.40% | 26.55 ± 0.23 |
| **LightGBM (L1 Point)** | **25.48** | **39.10** | **44.91** | **0.5968** | **65.76%** | **25.78 ± 0.28** |
| **LightGBM Quantile (`q50`, Production)** | **25.05** | — | — | **0.6084** | — | Pinball `12.53` |

- **Statistical Significance (LightGBM vs. XGBoost):** Paired Wilcoxon Signed-Rank $W = 21{,}266{,}811$, $p = 4.54 \times 10^{-85}$ (`57.7%` container-level win rate).
- **Conformal Calibration (`pre_arrival_strict`):** Empirical coverage reaches `80.42%` (`±39.70 h`), **`90.04%` (`±61.34 h`)**, and `95.04%` (`±89.25 h`) for 80/90/95% nominal targets.

### 2. Experiment A — Offline Discrete-Event Simulation (5 Non-Overlapping Windows, 10 Blocks × 4 Tiers)

| Load & Peak YOR | Manual Static (moves) | K-Proto Physical (No Dwell) | K-Proto + Dwell (Dock-Sense) | Quantile Triage | Oracle Upper Bound |
|---|---:|---:|---:|---:|---:|
| `1,000` ctr (YOR 75%) | 514.4 ± 13.0 | 564.8 (**+9.80% worse**) | 463.2 (**−9.95%**) | **444.4 (−13.61%)** | 38.4 (−92.53%) |
| `2,000` ctr (YOR 80%) | 1,248.8 ± 73.3 | 1,298.0 (**+3.94% worse**) | **972.6 (−22.12%)** | 1,008.2 (−19.27%) | 122.0 (−90.23%) |
| `3,000` ctr (YOR 85%) | 1,997.4 ± 197.7 | 2,058.0 (**+3.03% worse**) | **1,579.4 (−20.93%)** | 1,644.4 (−17.67%) | 197.4 (−90.12%) |

> [!NOTE]
> Partitioning the yard by physical attributes alone (**K-Proto Physical**) degrades re-handling by **+3.03% to +9.80%** because it fragments storage space without separating exit schedules. Injecting predicted dwell time reverses this penalty and achieves the strongest reductions under heavy congestion (`80–85%` YOR).

### 3. Experiment B — Online 3D Multi-Scale Simulation & ISO 668 Audit

Evaluated chronologically via real `ts_stack` / `ts_vessel_atb` timestamps with strict vertical homogeneity ($\lceil n_{20}/T_{\max}\rceil + \lceil n_{40}/T_{\max}\rceil \le B \times R$):

| Real Preset (Capacity Profile) | Placed / `QUEUED` | ISO 668 Violations | Manual FIFO | XGBoost | LightGBM + K-Proto |
|---|---:|---:|---:|---:|---:|
| `quick_50` (`114 TEU`) | 50 / 0 | **0 / 0 / 0** | 23× | 26× | **20× (−13.0%)** |
| `shift_250` (`620 TEU`) | 250 / 0 | **0 / 0 / 0** | 169× | **141×** | 156× (−7.7%) |
| `block_l_day1` (`768 TEU`) | 510 / 0 | **0 / 0 / 0** | 343× | 361× | **236× (−31.2%)** |
| `block_l_day1` (`600 TEU`, tight) | 389 / 121 | **0 / 0 / 0** | 303× | 275× | **258× (−14.9%)** |
| `terminal_day1_sep09` (`5,592 TEU`) | 3,477 / 0 | **0 / 0 / 0** | 3,063× | 2,239× | **2,006× (−34.5%)** |
| `peak_2day_sep03_04` (`5,200 TEU`) | 3,164 / 267 | **0 / 0 / 0** | 2,406× | 1,790× | **1,605× (−33.3%)** |

### 4. Early Warning System Audit (`15,851` Hourly Steps)

- **Reactive EWS (Primary Production Alarm):** Achieves **`Precision = 1.00`** (`0` false positives) and **`F1 = 0.58–0.87`** across 3 severity tiers (`WARNING ≥ 75%`, `CRITICAL ≥ 85%`, `OVERFLOW > 100%`) with automatic resolution when occupancy subsides.
- **Projective EWS (Read-Only Advisory):** Without public future vessel arrival schedules, discharge-only projections peak at **`F1 = 0.4810`** (`WARNING 24 h`, `Precision = 0.7937`) and are intentionally displayed as a non-alarming advisory panel to prevent operator alarm fatigue.

---

## Quick Start

### Prerequisites

- **Node.js 20+** and **npm 10+**
- **Python 3.12** (recommended with [`uv`](https://docs.astral.sh/uv/) or `venv`)
- *(Optional)* **Docker Desktop** for single-command containerized launch

### Option 1: Local Development (Windows / PowerShell)

```powershell
# 1. Install Node.js workspace dependencies (apps/web + apps/server)
npm install

# 2. Create Python environment for the ML inference engine
cd services\ml-engine
uv venv --python 3.12 .venv
uv pip install --python .venv\Scripts\python.exe -r requirements.txt
cd ..\..

# 3. Initialize SQLite WAL schema
npm run db:push
```

> [!TIP]
> Pre-trained model artifacts (`services/ml-engine/artifacts/*.joblib`, `kproto.pkl`) and 5 multi-scale simulation presets (`apps/server/data/presets/*.json`) are already included so you can run the full stack immediately without retraining.

Start all three services in separate terminals:

```powershell
# Terminal 1 — FastAPI ML Engine (http://127.0.0.1:8000)
cd services\ml-engine
.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000

# Terminal 2 — Fastify Core API (http://127.0.0.1:4000)
npm run dev:server

# Terminal 3 — React 19 + WebGL 3D Web App (http://localhost:3000)
npm run dev:web
```

Open **http://localhost:3000** in your browser. Press **`Ctrl+K`** inside the app to search containers by unique BIC code across all 10 yard blocks, or use the top **Demo Tour Bar** to step through the operational workflow.

### Option 2: Docker Compose

```bash
docker compose up --build
```

Services bind to Web `:3000` (Nginx), Core API `:4000`, and ML Engine `:8000`. Database tables and the 10 calibrated blocks are initialized automatically on first startup.

---

## Verification & Testing

<details>
<summary><strong>Run Automated Test Suites, Type Checks & Retraining Pipeline</strong></summary>

### Build & Typecheck

```powershell
npm run build --workspace=apps/web
npm run build --workspace=apps/server
```

### ML API Contract Tests (`18/18 pytest`) & ISO 668 Audit

```powershell
cd services\ml-engine
.\.venv\Scripts\python.exe -m pytest test_api.py -q
.\.venv\Scripts\python.exe verify_artifacts.py
```

### Full ML Retraining Pipeline *(Optional — ~3 minutes on CPU)*

```powershell
cd services\ml-engine
.\.venv\Scripts\python.exe data\etl.py
.\.venv\Scripts\python.exe train.py --split within
.\.venv\Scripts\python.exe train_quantile.py --variant pre_arrival_strict
.\.venv\Scripts\python.exe train_kproto.py
.\.venv\Scripts\python.exe evaluate_models.py
.\.venv\Scripts\python.exe benchmark_kproto.py
.\.venv\Scripts\python.exe export_simulation_presets.py
```

</details>

<details>
<summary><strong>Core REST API Endpoints Reference</strong></summary>

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/yard/blocks` | Live occupancy across 10 blocks + `maxBays / maxRows / maxTiers` + active capacity profile |
| `GET` | `/api/yard/slots` | 3D/2D bay–row–tier container coordinates and ISO 668 stack metadata |
| `POST` | `/api/yard/profile` | Switch yard calibration preset (`mendeley_calibrated` 5,592 TEU, `demo_tight` 1,004 TEU, `legacy_full` 13,344 TEU) |
| `POST` | `/api/yard/queue/dispatch` | Auto-promote waiting `QUEUED` overflow containers when block capacity becomes available |
| `GET` | `/api/containers` | Paginated containers + dwell predictions + `origin` (`BAPLIE` vs. `SIMULASI`) |
| `POST` | `/api/containers/batch` | Idempotent BAPLIE manifest ingestion (up to 5,000 containers/batch; returns HTTP `400` on Zod error, `502` if ML offline) |
| `POST` | `/api/containers/reassign` | Bulk block reassignment (`409` on insufficient capacity) |
| `GET` | `/api/simulation/presets` | List 5 real Mendeley simulation scenarios (`50` to `3,477` units) |
| `POST` | `/api/simulation/compare` | Run online sequential ISO 668 comparison (Manual FIFO vs. XGBoost vs. LightGBM + K-Prototypes) |
| `GET` | `/api/alerts` | Active 3-tier EWS alerts (`WARNING`, `CRITICAL`, `OVERFLOW`) |
| `GET` | `/api/alerts/projection` | Read-only H-hour occupancy projection wave (`+3/6/12/24/48 h`) |
| `POST` | `/api/alerts/run-ews` | Trigger reactive EWS evaluation with auto-resolve |
| `GET` | `/api/ml/model-info` | Live model metrics, conformal intervals, and K-Prototypes cluster centroids |
| `POST` | `/api/ml/compare` | Single-container live LightGBM vs. XGBoost + K-Prototypes distance breakdown |

</details>

---

## Project Structure

```text
docksense/
├── apps/
│   ├── web/                    # React 19 + Vite 8 + Tailwind v4 + WebGL 3D Digital Twin
│   │   └── src/
│   │       ├── pages/          # Dashboard, Workflow (Simulasi 3D), Yard, Alerts, Analytics, Reports
│   │       └── components/
│   │           ├── three/      # Adaptive Hybrid 3D (YardBlock3D, BatchCompareYard3D, SimulatorYard3D, isoSpec)
│   │           └── analytics/  # ModelComparison, KProtoMapping, LiveSimulator, EwsRehandling
│   └── server/                 # Fastify 5 + Drizzle ORM + SQLite WAL
│       ├── src/modules/        # alerts (EWS + projection), ml (FastAPI client), simulation (ISO 668 planner), yard (presets)
│       └── data/presets/       # 5 verified multi-scale Mendeley scenarios (50–3,477 units)
├── services/ml-engine/         # FastAPI inference server, ETL, training, conformal, K-Prototypes, DES benchmarks
│   ├── artifacts/              # Serialized joblib/pkl models & JSON evaluation reports
│   └── notebooks/              # Reproducible Jupyter exploration & GPU vs. CPU benchmark notebooks
├── docs/                       # Technical design docs, metrics single source of truth, and glossary
├── .interface-design/          # Maritime Control Console design system tokens & elevation rules
└── docker-compose.yml          # Multi-service production container orchestration
```

---

## Academic Context

Developed as an Undergraduate Final Project (*Tugas Akhir S-1 Informatika*), Faculty of Informatics, **Telkom University (Bandung)** by **Muhammad Ragil (`103012300015`)**.  
Public source dataset: *Event Log Dwelling Time Dataset* (Mendeley Data, CC BY 4.0) with contextual port traffic indicators from IMF PortWatch.
