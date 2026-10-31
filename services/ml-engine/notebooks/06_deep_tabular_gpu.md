# Eksperimen Deep Tabular di GPU vs LightGBM

Notebook ini adalah **eksperimen pembanding**, bukan pelatihan ulang model produksi.
Aturan yang dipegang (lihat `notebooks/README.md`):

| Aturan | Isi |
|---|---|
| Data | dataset inti 2021-08..09 (78.594 kasus → train 41.793 / test 10.448) |
| Split | `within_period_split` 80/20, seed 42 (sama dengan `train.py`) |
| Fitur | `PRE_STRICT_SPEC` yang sudah dibekukan (8 fitur, guard leakage aktif) |
| Metrik | MAE, RMSE, WAPE, Spearman ρ, ±12/24 jam |
| Output | `artifacts/experiments/06_deep_tabular_gpu.json` |
| Aturan ganti model | MAE turun ≥ 3 % **dan** ρ tidak turun > 0,01 |

Tujuan: menjawab satu pertanyaan — *apakah GPU MLP (atau ensemble-nya) layak
menggantikan LightGBM untuk klaim skripsi?*
