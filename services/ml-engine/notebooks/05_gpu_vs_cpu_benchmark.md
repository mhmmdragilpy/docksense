# Benchmark GPU vs CPU untuk tiga keluarga model di data nyata (PRE_STRICT)

Pertanyaan yang dijawab notebook ini **sebelum** training apa pun:

1. Apakah GPU tersedia untuk LightGBM? XGBoost? PyTorch?
2. Untuk dataset ini (42 ribu train, 8 fitur), GPU **benar-benar** lebih cepat atau
   hanya "dikonfigurasi"?
3. Apakah hasil di GPU **identik** dengan CPU (tidak ada kerugian akurasi)?
4. Kapan GPU mulai layak?

Semua angka diukur di mesin ini: **RTX 2050 4 GB, sm_86, 16 SM**, torch 2.14.1+cu130,
LightGBM 4.7.0 (wheel PyPI), XGBoost 3.4.1.

> Model final (klaim skripsi) tetap LightGBM CPU sesuai `train.py`. GPU adalah lantai
> untuk eksperimen deep tabular, bukan pengganti tanpa bukti.
