# Notebook 00 — Orientasi dataset & kesiapan lingkungan

Tujuan: sebelum menyentuh training, kenali **setiap dataset** yang dimiliki repo ini:
apa isinya, kualitasnya, apa yang sah dipakai, dan apa yang tidak. Notebook ini juga
mengecek lingkungan GPU (CUDA) yang akan dipakai untuk eksperimen deep learning.

| # | Dataset | Lokasi | Peran |
|---|---|---|---|
| 1 | Event Log Dwelling Time (Mendeley, CC BY 4.0) | `DATA/*.xlsx` → `data/processed/` | **satu-satunya** sumber angka akurasi |
| 2 | Skema sintetis `port-container-dwell-time-log` (CC0) | `data/synthetic/` | uji arsitektur + desain survival |
| 3 | PortWatch Indonesia (HDX/IMF) | `data/public/portwatch_indonesia.csv` | konteks makro Tanjung Priok |
| 4 | Slide Kinerja Operasional Pelindo | `data/public/pelindo_ops_*.jpg` | konteks skala (TEU/bulan) |

> Aturan yang dipegang sepanjang notebook: dataset 2–4 **tidak** masuk training dan
> **tidak** menghasilkan klaim MAE/ρ.

Untuk membuka: dari folder `services/ml-engine` jalankan

```powershell
.\.venv\Scripts\python.exe -m jupyter lab notebooks
```
lalu pilih kernel **"Dock-Sense ML (Python 3.12 + CUDA)"**.
