# Cek Lingkungan & Uji GPU CUDA

Sebelum training apa pun, pastikan:

1. Kernel notebook memakai venv `services/ml-engine/.venv`.
2. `torch` yang terpasang adalah **build CUDA** dan benar-benar menemukan GPU.
3. Header asli tabel dwell 2,2 juta kolom **tidak** ada; yang dipakai hanya kolom
   yang dibutuhkan (hemat RAM: laptop ini murni GPU 4 GB + RAM terbatas).

GPU di mesin ini: **NVIDIA GeForce RTX 2050 (4 GB, sm_86)** — sudah diuji: FP32 matmul
±2,7 TFLOP/s. Catatan realistis: LightGBM/XGBoost (histogram) tetap CPU-bound dan
sudah dioptimalkan untuk data tabular 52 ribu baris; GPU akan dipakai untuk
**eksperimen jaringan tabular (MLP/PyTorch)** dan **embedding 2D**, bukan untuk
menggantikan LGBM tanpa alasan.

> Catatan kejujuran: `device='cuda'` untuk LightGBM tersedia tetapi pada 52 ribu baris
> hampir selalu **lebih lambat** dari CPU (biaya transfer + kernel kecil).
> Eksperimen di notebook 05 akan mengukur ini, bukan mengasumsikan.
