# EWS ensemble: uji klaim "proyeksi belum mengalahkan deteksi reaktif"

`ewsv3.py` menjalankan tiga moda proyeksi okupansi pada periode evaluasi 2021-08..09
(blok, ambang 75 %/85 %, horizon 6/12/24 jam — sama dengan `ews_eval.py`):

| Moda | Cara menaksir P(slot masih terpakai x jam lagi) | Keterangan |
|---|---|---|
| `global` | Kaplan-Meier in-sample seluruh periode | perilaku produksi = **batas atas** (survival dibangun dari data yang sama) |
| `walkfwd` | empiris dari 60 trace terakhir yang keluar sebelum t | **tanpa kebocoran** |
| `dwell` | 1 bila prediksi q90 ensemble > jam tunggu | memakai prediksi model test-set; kontainer non-test jatuh ke walk-forward |

Pembanding: `baseline_now` (status sekarang, engine produksi) dan `oracle`
(proyeksi yang tahu kedatangan pasti). Angka produksi dari `artifacts/ews_eval.json`
dibandingkan per (ambang, horizon).

Pertanyaan yang dijawab: *apakah KLaim §7 (`RESULTS.md`) berubah bila survival tidak
memakai data masa depan?*
