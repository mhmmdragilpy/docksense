# Daftar Singkatan dan Glosarium — DockSense

Dokumen acuan standar istilah dan singkatan untuk **Buku Tugas Akhir** (`Proposal_Siap_Compile/`) dan **Paper IEEE** (`Paper_IEEE/`). Gunakan definisi yang seragam di seluruh bab agar tidak terjadi inkonsistensi istilah.

---

## A. Operasional Pelabuhan, Terminal & Peti Kemas

| Singkatan / Istilah | Kepanjangan | Definisi Singkat |
|---|---|---|
| **ATB** | *Actual Time of Berthing* | Waktu aktual kapal selesai sandar di dermaga. |
| **BAPLIE** | *Bayplan/Stowage Plan Occupied and Empty Locations* | Format pesan manifes standar UN/EDIFACT berisi daftar dan posisi peti kemas di kapal sebelum dibongkar. |
| **Bay / Row / Tier** | Koordinat 3D Blok Yard | **Bay** = posisi memanjang; **Row** = posisi melintang/baris; **Tier** = tingkat tumpukan vertikal (1 paling bawah). |
| **BIC** | *Bureau International des Containers* | Kode identifikasi unik peti kemas standar ISO 6346 (4 huruf pemilik + 6 digit seri + 1 *check digit*, mis. `MSKU 482190 1`). |
| **CSC** | *International Convention for Safe Containers* | Standar keselamatan struktural dan plakat kelayakan peti kemas. |
| **CY** | *Container Yard* | Lapangan penumpukan peti kemas di terminal pelabuhan atau depo. |
| **DRY / RFR / TNK** | *Dry / Reefer / Tank* | Tipe peti kemas: kering standar (`DRY`), berpendingin (`RFR`), tangki (`TNK`). |
| **Dwell Time** | Waktu Tinggal Peti Kemas | Durasi (jam/hari) kontainer berada di lapangan penumpukan sejak ditumpuk hingga keluar (*unstack/gate-out*). |
| **FIFO** | *First-In, First-Out* | Strategi manual planner yang menempatkan kontainer berurutan sesuai waktu kedatangan. |
| **ISO 668** | *International Organization for Standardization 668* | Standar internasional dimensi dan *corner casting* peti kemas (dasar larangan menumpuk 40ft di atas 20ft). |
| **LIFO** | *Last-In, First-Out* | Strategi penumpukan vertikal yang menempatkan kontainer keluar tercepat di tier paling atas agar langsung terangkat tanpa *re-handling*. |
| **O/T / OVD / FLT** | *Open Top / Over-Dimensional / Flat Rack* | Tipe peti kemas khusus: atap terbuka (`O/T`), melebihi dimensi standar (`OVD`), rangka datar (`FLT`). |
| **Re-handling** | *Shifting* / Bongkar Ulang | Gerakan tambahan crane RTG untuk memindahkan kontainer penghalang di atas kontainer target. |
| **RTG** | *Rubber Tyred Gantry* | Crane gantri beroda karet untuk memindahkan dan menumpuk kontainer di blok yard. |
| **TEU** | *Twenty-foot Equivalent Unit* | Satuan standar kapasitas peti kemas 20 kaki (`20ft = 1 TEU`, `40ft = 2 TEU`). |
| **TOS** | *Terminal Operating System* | Sistem informasi manajemen operasional terminal peti kemas. |
| **YOR** | *Yard Occupancy Ratio* | Rasio keterisian lapangan penumpukan ($\text{TEU terpakai} / \text{kapasitas TEU} \times 100\%$). |
| **22G1 / 45G1** | Kode Ukuran & Tipe ISO | `22G1` = peti kemas 20ft standar; `45G1` = peti kemas 40ft *High Cube*. |

---

## B. Dokumen Kepabeanan & Status Data Manifes (Dataset Mendeley)

| Singkatan / Kode | Kepanjangan / Arti | Definisi Singkat |
|---|---|---|
| **BC 2.3** | Dokumen Bea Cukai 2.3 | Pemberitahuan impor barang untuk ditimbun di Tempat Penimbunan Berikat (TPB). |
| **BCF 2.6 / TMBLU / NNMITA / LAIN2** | Kode Layanan Dokumen Pengeluaran (`job_del_doctype`) | Kategori kode dokumen pengeluaran khusus pada catatan operasional dataset terminal Mendeley. |
| **IN_YARD** | Kontainer Eksisting di Yard | Kontainer yang sudah berada di lapangan sebelum gelombang kedatangan baru. |
| **PIB** | Pemberitahuan Impor Barang | Dokumen pemberitahuan pabean impor oleh importir. |
| **PLP** | Pindah Lokasi Penimbunan | Persetujuan pemindahan lokasi penimbunan kontainer dari TPS pelabuhan ke depo/TPS lain. |
| **PRE_ARRIVAL** | Pra-Kedatangan | Kontainer yang sudah terdaftar di manifes tetapi belum masuk secara fisik ke slot blok. |
| **QUEUED** | Status Antrean Overflow | Kontainer yang tertahan pada Daftar Antrean Overflow karena kapasitas TEU/slot blok telah tercapai (100%). |
| **SPPB** | Surat Persetujuan Pengeluaran Barang | Dokumen Bea Cukai yang mengizinkan peti kemas impor dikeluarkan dari area pelabuhan. |
| **`ts_baplie` / `ts_vessel_atb` / `ts_discharge` / `ts_stack` / `ts_unstack`** | *Timestamp* Siklus Hidup Kontainer | Urutan waktu dari penerimaan manifes BAPLIE, kapal sandar (ATB), bongkar, penumpukan di yard, hingga keluar (ground truth). |
| **WAITING_DISCHARGE** | Menunggu Bongkar | Kontainer terdaftar pada gelombang masuk yang masih menunggu proses bongkar/penumpukan. |

---

## C. Machine Learning, Statistik & Evaluasi

| Singkatan / Istilah | Kepanjangan | Definisi Singkat |
|---|---|---|
| **5-Fold CV** | *5-Fold Cross-Validation* | Validasi silang 5 lipatan untuk menguji stabilitas performa model regresi. |
| **CI 90% / Conformal** | *Conformal Prediction Interval* 90% | Rentang ketidakpastian prediksi terkalibrasi secara empiris untuk mencakup $\approx 90\%$ nilai aktual. |
| **Confusion Matrix** | Matriks Kebingungan (`TP, FP, TN, FN`) | Evaluasi ketepatan klasifikasi peringatan EWS (*True/False Positive & Negative*). |
| **Data Leakage** | Kebocoran Data | Masuknya informasi masa depan (mis. `ts_unstack`) ke fitur pelatihan/prediksi; dicegah dengan firewall karantina fitur. |
| **DES** | *Discrete Event Simulation* | Simulasi kejadian diskrit untuk mengevaluasi penurunan *re-handling* berkapasitas identik. |
| **EWS** | *Early Warning System* | Sistem Peringatan Dini kepadatan yard (Waspada $\ge 75\%$, Kritis $\ge 85\%$, Overflow $> 100\%$). |
| **$\gamma$ (Gamma)** | Bobot Fitur Kategorik K-Prototypes | Parameter penyeimbang jarak Hamming kategorik terhadap jarak Euclidean numerik pada K-Prototypes. |
| **K-Prototypes** | *K-Prototypes Clustering* | Algoritma pengelompokan data campuran (numerik + kategorik) untuk pemetaan zona Cepat/Sedang/Lambat. |
| **LightGBM** | *Light Gradient Boosting Machine* | Algoritma *gradient boosting* berbasis pohon (*leaf-wise*), model regresi kuantil utama DockSense. |
| **MAE** | *Mean Absolute Error* | Rata-rata galat absolut prediksi terhadap aktual (jam). |
| **q25 / q50 / q75 / q90** | Kuantil Prediksi | Distribusi prediksi durasi tinggal: median (`q50`) hingga batas risiko tinggal lama (`q90`). |
| **RMSE** | *Root Mean Squared Error* | Akar rata-rata kuadrat galat prediksi (lebih sensitif terhadap outlier ekstrem). |
| **Silhouette Score** | Koefisien Siluet | Ukuran kualitas pemisahan antar-klaster (rentang $-1$ s.d. $+1$). |
| **Spearman $\rho$** | Korelasi Peringkat Spearman | Mengukur keselarasan urutan prediksi terhadap urutan keluar aktual (kritis untuk penumpukan LIFO). |
| **WAPE** | *Weighted Absolute Percentage Error* | Rasio total galat absolut terhadap total durasi tinggal aktual (%). |
| **Wilcoxon Test** | *Wilcoxon Signed-Rank Test* | Uji statistik non-parametrik untuk memverifikasi signifikansi selisih galat LightGBM vs XGBoost. |
| **XGBoost** | *Extreme Gradient Boosting* | Algoritma *gradient boosting* pembanding (*level-wise*). |

---

## D. Arsitektur Perangkat Lunak & Visualisasi 3D

| Singkatan | Kepanjangan | Definisi Singkat |
|---|---|---|
| **API / REST** | *Application Programming Interface / Representational State Transfer* | Antarmuka komunikasi HTTP/JSON antara Web React, Server Fastify, dan ML Engine FastAPI. |
| **CSV / JSON** | *Comma-Separated Values / JavaScript Object Notation* | Format pertukaran data manifes BAPLIE dan laporan shift. |
| **FPS** | *Frames Per Second* | Kelancaran laju bingkai render simulasi 3D. |
| **KPI** | *Key Performance Indicator* | Indikator kinerja utama operasional shift. |
| **LOD** | *Level of Detail* | Optimasi grafis 3D (Hero detail + *InstancedMesh*) untuk menampung ribuan kontainer secara responsif. |
| **OKLCH** | *Oklab Lightness, Chroma, Hue* | Ruang warna seragam perseptual yang dipakai pada sistem token desain Tailwind v4 DockSense. |
| **UI / UX** | *User Interface / User Experience* | Antarmuka pengguna dan alur interaksi operasional. |
| **WCAG** | *Web Content Accessibility Guidelines* | Standar aksesibilitas kontras, fokus keyboard, dan keterbacaan antarmuka web. |
| **WebGL** | *Web Graphics Library* | API grafis 3D di peramban yang menjalankan Digital Twin Three.js / React Three Fiber. |
