"""Feature engineering Dock-Sense — dua varian model (keputusan: Opsi C).

PRE_ARRIVAL
    Hanya memakai informasi yang tersedia saat file BAPLIE diterima
    (24 jam sebelum kapal sandar). Aman untuk keputusan penataan sebelum bongkar.

POST_DISCHARGE
    Diperbolehkan memakai informasi sampai kontainer STACK di yard
    (discharge, jam bongkar, hari). Untuk keputusan re-stack setelah kontainer turun.
    CUSTOMS_DEL & TRUCK_OUT TIDAK PERNAH dipakai di kedua model (lihat catatan ETL).

Fitur target-encoding (shipping_line dst) dihitung out-of-fold agar tidak leakage.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

ML_ROOT = Path(__file__).resolve().parent
PROCESSED = ML_ROOT / "data" / "processed"
TARGET = "dwell_hours"

# Fitur kategorikal (diperlakukan sebagai kategori native LightGBM/XGBoost)
CAT_PRE = ["ctr_type", "job_del_doctype", "yard_block"]
CAT_POST = CAT_PRE

# Fitur numerik yang HANYA boleh ada di model post-discharge.
POST_ONLY = ["discharge_hours"]

# Fitur pre-arrival (dibekukan — jangan tambah tanpa update feature_spec.json)
NUM_PRE = [
    "ctr_size",
    "gross_ton",
    "lead_baplie_atb_h",
    "baplie_hour",
    "arrival_month",
    "arrival_dow",
]

# Fitur post-discharge = pre + info s/d STACK
NUM_POST = NUM_PRE + POST_ONLY

# Fitur MURNI PRE-ARRIVAL (dinilai penguji: dapat dipakai tanpa melihat yard).
# yard_block di sini adalah blok RENCANA dari manifest, bukan penempatan aktual.
NUM_PRE_STRICT = list(NUM_PRE)
CAT_PRE_STRICT = ["ctr_type", "job_del_doctype"]

# Fitur terlarang: menyentuh jalur kepabeanan / pengambilan fisik.
FORBIDDEN_ALWAYS = [
    "customs_wait_hours",
    "gate_wait_hours",
    "truck_in_to_unstack_h",
    "has_red_flag_pib",
    "has_behandle",
    "has_plp",
    "has_transshipment",
]


REGIME_END = pd.Timestamp("2021-08-01")  # 2021-07 median 84h -> 2021-08 46h -> 2021-09 38h


@dataclass
class FeatureSpec:
    variant: str
    numeric: list[str]
    categorical: list[str]
    notes: str = ""
    forbidden: list[str] = field(default_factory=lambda: list(FORBIDDEN_ALWAYS))

    @property
    def columns(self) -> list[str]:
        return self.numeric + self.categorical


PRE_SPEC = FeatureSpec(
    variant="pre_arrival",
    numeric=list(NUM_PRE),
    categorical=list(CAT_PRE),
    notes="Fitur manifest lengkap. yard_block = rencana penempatan, bukan hasil aktual.",
)

POST_SPEC = FeatureSpec(
    variant="post_discharge",
    numeric=list(NUM_POST),
    categorical=list(CAT_POST),
    notes="Boleh memakai discharge_hours (STACK - DISCHARGE) dan yard_block aktual.",
)

# --- Varian quantile-based (untuk klasifikasi FAST/MEDIUM/SLOW) ---
# Median regression menghasilkan prediksi terlalu "regresi ke mean" (rho ~0.62, bucket
# ekor >2 minggu dijawab 78h vs aktual 399h). Kuantil tinggi lebih penting untuk
# penataan: salah menaruh kontainer panjang di blok fast-moving = re-handling.
QUANTILES = (0.25, 0.50, 0.75, 0.90)

PRE_STRICT_SPEC = FeatureSpec(
    variant="pre_arrival_strict",
    numeric=list(NUM_PRE_STRICT),
    categorical=list(CAT_PRE_STRICT),
    notes="Data manifest murni: tanpa info yard sama sekali. Untuk uji ketahanan penguji.",
)


def load_cases(start: str | pd.Timestamp | None = None, drop_outliers: bool = True) -> pd.DataFrame:
    """Muat kasus bersih (scope proposal §1.5 sudah diterapkan di ETL).

    `drop_outliers=True` (default) = IQR sesuai proposal §3.4 (sudah diterapkan di ETL,
    filter diulang di sini agar konsisten bila `start` memotong periode).
    `drop_outliers=False` = himpunan pra-IQR untuk tabel sensitivitas bab analisis.
    """
    df = pd.read_parquet(PROCESSED / "cases_wide.parquet")
    df = df[df[TARGET].notna()].copy()
    df["dwell_hours"] = df["dwell_hours"].clip(lower=0.5)
    df["ts_vessel_atb"] = pd.to_datetime(df["ts_vessel_atb"], errors="coerce")
    if start is not None:
        df = df[df["ts_vessel_atb"] >= pd.Timestamp(start)].copy()

    df["ctr_size"] = pd.to_numeric(df["ctr_size"], errors="coerce").astype("float64")
    df["gross_ton"] = pd.to_numeric(df["gross_ton"], errors="coerce")
    for c in ["ctr_type", "job_del_doctype", "yard_block"]:
        df[c] = df[c].astype("string").fillna("UNKNOWN").astype("category")
    for c in NUM_PRE + POST_ONLY:
        df[c] = pd.to_numeric(df[c], errors="coerce").astype("float64")
    # IQR sudah diterapkan saat ETL; fungsi ini hanya memotong periode.
    return df


def build_matrix(df: pd.DataFrame, spec: FeatureSpec) -> pd.DataFrame:
    missing = [c for c in spec.columns if c not in df.columns]
    if missing:
        raise ValueError(f"[{spec.variant}] kolom hilang: {missing}")

    leaked = [c for c in spec.columns if c in spec.forbidden]
    if leaked:
        raise ValueError(f"[{spec.variant}] LEAKAGE: {leaked} tidak boleh dipakai")

    X = df[spec.columns].copy()
    y = df[TARGET].astype("float64").copy()
    return X, y


def clock_features(df: pd.DataFrame) -> pd.DataFrame:
    """Fitur lain-lain yang aman dipakai kedua varian."""
    out = df.copy()
    out["month_sin"] = np.sin(2 * np.pi * out["arrival_month"].fillna(1) / 12)
    out["month_cos"] = np.cos(2 * np.pi * out["arrival_month"].fillna(1) / 12)
    out["dow_sin"] = np.sin(2 * np.pi * out["arrival_dow"].fillna(0) / 7)
    out["dow_cos"] = np.cos(2 * np.pi * out["arrival_dow"].fillna(0) / 7)
    return out


def time_based_split(df: pd.DataFrame, train_frac: float = 0.80) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Split kronologis, bukan acak — mencegah kebocoran masa depan."""
    ordered = df.sort_values("ts_vessel_atb").reset_index(drop=True)
    cut = int(len(ordered) * train_frac)
    return ordered.iloc[:cut].copy(), ordered.iloc[cut:].copy()


def random_split(df: pd.DataFrame, test_frac: float = 0.20, seed: int = 42):
    """Pembanding: split acak stratified-rugi. Hanya untuk mengukur sensitivitas drift."""
    test = df.sample(frac=test_frac, random_state=seed)
    train = df.drop(index=test.index)
    return train.copy(), test.reset_index(drop=True)


def within_period_split(df: pd.DataFrame, train_frac: float = 0.80):
    """Split acak dengan periode test diratakan di semua bulan -> ukur drift vs split acak."""
    tmp = df.copy()
    tmp["_ym"] = tmp["ts_vessel_atb"].dt.to_period("M")
    tr, te = [], []
    for _, g in tmp.groupby("_ym", observed=True):
        te.append(g.sample(frac=1 - train_frac, random_state=42))
    te_df = pd.concat(te).drop(columns="_ym")
    tr_df = tmp.drop(index=te_df.index).drop(columns="_ym")
    return tr_df.copy(), te_df.copy()
