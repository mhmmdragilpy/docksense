# Panduan Notebook (Jupyter Lab lokal + GPU CUDA)

Kernel: **Dock-Sense ML (Python 3.12 + CUDA)** — memakai `services/ml-engine/.venv`
(torch 2.14.1+cu130, RTX 2050 4 GB).

Mulai dari folder `services/ml-engine`:

```powershell
.\.venv\Scripts\python.exe -m jupyter lab notebooks
```

## Urutan notebook

| # | Notebook | Isi | Keputusan yang dihasilkan |
|---|---|---|---|
| 00 | `00_dataset_overview` | inventaris 4 dataset, lingkungan, GPU | dataset mana sah untuk apa |
| 01 | `01_synthetic_deepdive` | kualitas generator sintetis, censoring, Cox/Kaplan-Meier, kontrak skema | sintetis = arsitektur saja |
| 02 | `02_public_context_deepdive` | PortWatch Tanjung Priok + slide Pelindo | angka konteks untuk BAB I/IV |
| 03 | `03_core_dataset_deepdive` | profil dwell, drift, leakage guard, nilai flag pabean | fitur yang tersedia & plafon akurasi |
| 04 | `04_gpu_environment` | torch/CUDA, benchmark GEMM, MLP CPU vs GPU | GPU siap, tapi bukan untuk 52 ribu baris |
| 05 | `05_gpu_vs_cpu_benchmark` | LGBM/XGB/MLP CPU vs GPU terukur | GPU = MLP lebar besar, bukan tree booster |
| 06 | `06_deep_tabular_gpu` | MLP GPU (sweep + 3 seed) vs LightGBM vs ensemble | MLP sendirian **tidak** layak; ensemble LGB+MLP **kandidat v3** (MAE −4,2 %, ρ +0,02) |
| 07 | `07_ews_ensemble` | konformal + triage + EWS untuk ensemble | konformal ✅, triage ✅ kandidat v3, **EWS ❌** (deteksi reaktif tetap menang) |
| 08 | `08_rehandling_ensemble` | simulasi re-handling static vs LGB vs ensemble | **ensemble tidak lebih baik di penempatan → tetap LightGBM** (`RESULTS.md` §9E) |

## Konvensi kerja (dipakai notebook 06+ untuk training)

1. Semua angka model berasal dari dataset inti (`data/processed/cases_wide.parquet`).
2. Split tetap `within_period_split` (80/20, test merata Agustus–September 2021).
3. Metrik utama: **MAE, RMSE, Spearman ρ, ±24 jam**; MAPE tidak dipakai.
4. Setiap eksperimen baru wajib:
   - memakai `features.PRE_STRICT_SPEC` (atau spec baru di `features.py`, bukan kolom ad-hoc);
   - mencatat hasil ke `artifacts/experiments/<nama>.json` (bukan menimpa `metrics.json`);
   - hanya menggantikan model produksi bila MAE test lebih baik **dan** ρ tidak turun.
5. GPU: `device="cuda"` hanya untuk MLP; tree booster tetap CPU (bukti NB 05).

## Skrip pendukung notebook 06–07

```powershell
.\.venv\Scripts\python.exe ensemble_v3.py   # MLP quantile GPU + konformal + triage (~13 menit)
.\.venv\Scripts\python.exe ews_v3.py        # EWS ensemble 3 moda (~30 detik)
```

## Menjalankan ulang semua notebook tanpa UI

```powershell
$env:MPLBACKEND="Agg"
Get-ChildItem notebooks\*.ipynb | ForEach-Object {
  .\.venv\Scripts\python.exe -m jupyter nbconvert --to notebook --execute --inplace $_.FullName --ExecutePreprocessor.timeout=2400
}
```
