import type { Cluster } from '../../lib/types';

/**
 * Standar dimensi luar kontainer ISO 668 dalam meter (1 unit Three.js = 1 meter).
 * Digunakan sebagai sumber tunggal agar proporsi 20ft vs 40ft dan tumpukan tier presisi.
 */
export const ISO_668 = {
  FT20: { length: 6.058, width: 2.438, height: 2.591, isoCode: '22G1', tareKg: 2250 },
  FT40: { length: 12.192, width: 2.438, height: 2.591, isoCode: '45G1', tareKg: 3750 },
  /**
   * Pitch slot bay (12,80 m) menampung 40ft penuh + celah 0,60 m antar bay,
   * sehingga kontainer 20ft (6,058 m) dan 40ft (12,192 m) tidak pernah saling bertabrakan
   * sambil memperlihatkan perbandingan panjang fisik 1:2 secara nyata.
   */
  BAY_PITCH: 12.8,
  /** Lebar kontainer 2,438 m + celah 0,44 m untuk spreader RTG antar row. */
  ROW_PITCH: 2.88,
  /** Tinggi 2,591 m + 0,024 m celah twist-lock antar tier. */
  TIER_PITCH: 2.615,
  CORNER_CASTING: { x: 0.19, y: 0.17, z: 0.19 },
} as const;

export type VisualMode = 'realistic' | 'cluster';

export interface ShippingLivery {
  name: string;
  body: string;
  accent: string;
  text: string;
}

/**
 * Palet cat baja maritim realistis (Corten steel coating, saturasi terkendali
 * agar terlihat industrial di bawah pencahayaan PBR, bukan plastik neon).
 */
export const SHIPPING_LIVERIES: Record<string, ShippingLivery> = {
  MSKU: { name: 'MAERSK', body: '#4986a8', accent: '#dcecf4', text: '#f4f8fb' },
  MRKU: { name: 'MAERSK', body: '#4986a8', accent: '#dcecf4', text: '#f4f8fb' },
  CMAU: { name: 'CMA CGM', body: '#1f3d66', accent: '#c8423c', text: '#eef4fb' },
  OOLU: { name: 'OOCL', body: '#9a312c', accent: '#f1f5f9', text: '#f8fafc' },
  TCLU: { name: 'TRITON TAL', body: '#b34b27', accent: '#f3e7dc', text: '#faf5f0' },
  TRHU: { name: 'TRITON INTL', body: '#824130', accent: '#fde68a', text: '#fffbeb' },
  TEMU: { name: 'TEXTAINER', body: '#1d694a', accent: '#e7f2ec', text: '#f1f8f4' },
  CAIU: { name: 'CAI INTL', body: '#664a8c', accent: '#e9d5ff', text: '#faf5ff' },
  EGHU: { name: 'EVERGREEN', body: '#1d694a', accent: '#e7f2ec', text: '#f1f8f4' },
  HLXU: { name: 'HAPAG-LLOYD', body: '#c4681c', accent: '#1f2937', text: '#111827' },
  MSCU: { name: 'MSC', body: '#9c7c2c', accent: '#1e242b', text: '#111827' },
  MEDU: { name: 'MSC', body: '#9c7c2c', accent: '#1e242b', text: '#111827' },
  ONEU: { name: 'ONE', body: '#973c68', accent: '#f8fafc', text: '#fdf2f8' },
  COSU: { name: 'COSCO', body: '#275382', accent: '#e2e8f0', text: '#f1f5f9' },
  SUDU: { name: 'HAMBURG SUD', body: '#a8332c', accent: '#f8fafc', text: '#ffffff' },
  OTHER: { name: 'INTERMODAL', body: '#3b5875', accent: '#cbd5e1', text: '#f1f5f9' },
};

const FALLBACK_LIVERIES: ShippingLivery[] = [
  { name: 'INTERMODAL', body: '#3b5875', accent: '#cbd5e1', text: '#f1f5f9' },
  { name: 'CARGO LINE', body: '#8c3d32', accent: '#f1e8e4', text: '#f8fafc' },
  { name: 'MARITIME', body: '#2c6352', accent: '#e2f0eb', text: '#f1f8f4' },
  { name: 'PACIFIC', body: '#4a5568', accent: '#e2e8f0', text: '#f8fafc' },
  { name: 'HARBOR', body: '#9e5d28', accent: '#f7ece0', text: '#ffffff' },
];

/** Warna semantik klaster K-Prototypes selaras dengan token @theme Dock-Sense. */
export const CLUSTER_HEX: Record<Cluster, { body: string; edge: string; badge: string; label: string; short: string }> = {
  FAST: { body: '#259668', edge: '#6ee7b7', badge: '#10b981', label: 'C0 · Cepat (Fast-Moving)', short: 'C0 FAST' },
  MEDIUM: { body: '#2f6fc4', edge: '#93c5fd', badge: '#3b82f6', label: 'C1 · Sedang (Medium-Dwell)', short: 'C1 MED' },
  SLOW: { body: '#7c4db8', edge: '#d8b4fe', badge: '#a855f7', label: 'C2 · Lambat (Long-Dwell)', short: 'C2 SLOW' },
};

export const BLOCK_GATE_INFO: Record<string, { distanceLabel: string; zoneHint: Cluster; description: string }> = {
  I: { distanceLabel: 'Gate #1 · Prioritas #1', zoneHint: 'FAST', description: 'Blok terdepan dekat gerbang truk (zona cepat C0)' },
  J: { distanceLabel: 'Gate #1 · Prioritas #2', zoneHint: 'FAST', description: 'Blok dekat gerbang truk (zona cepat C0)' },
  K: { distanceLabel: 'Gate #1 · Prioritas #3', zoneHint: 'FAST', description: 'Blok akses cepat dekat gerbang (zona cepat C0)' },
  L: { distanceLabel: 'Jalur Tengah · Sektor L', zoneHint: 'MEDIUM', description: 'Blok tengah dengan penumpukan seimbang (zona sedang C1)' },
  M: { distanceLabel: 'Jalur Tengah · Sektor M', zoneHint: 'MEDIUM', description: 'Blok tengah kapasitas tinggi (zona sedang C1)' },
  O: { distanceLabel: 'Jalur Tengah · Sektor O', zoneHint: 'MEDIUM', description: 'Blok tengah rotasi menengah (zona sedang C1)' },
  P: { distanceLabel: 'Zona Belakang · Penyangga', zoneHint: 'SLOW', description: 'Blok penyangga long-dwell jauh dari gerbang (zona C2)' },
  N: { distanceLabel: 'Zona Belakang · Penyangga', zoneHint: 'SLOW', description: 'Blok penyangga long-dwell / pemeriksaan PIB (zona C2)' },
  Z: { distanceLabel: 'Zona Khusus · Reefer/Hazard', zoneHint: 'SLOW', description: 'Blok isolasi khusus muatan reefer & bahaya' },
  YY: { distanceLabel: 'Zona Penyangga · Overflow', zoneHint: 'SLOW', description: 'Blok penyangga jangka panjang & overflow' },
};

export function extractPrefix(containerNumber: string, shippingLine?: string | null): string {
  const fromLine = shippingLine?.trim().toUpperCase();
  if (fromLine && fromLine !== 'OTHER' && fromLine.length >= 3) return fromLine.slice(0, 4);
  const clean = containerNumber.replace(/[^A-Za-z]/g, '').toUpperCase();
  if (clean.length >= 4) return clean.slice(0, 4);
  return 'OTHER';
}

export function resolveLivery(containerNumber: string, shippingLine?: string | null): ShippingLivery {
  const prefix = extractPrefix(containerNumber, shippingLine);
  if (SHIPPING_LIVERIES[prefix]) return SHIPPING_LIVERIES[prefix];
  let hash = 0;
  for (let i = 0; i < containerNumber.length; i++) hash = (hash * 31 + containerNumber.charCodeAt(i)) | 0;
  return FALLBACK_LIVERIES[Math.abs(hash) % FALLBACK_LIVERIES.length];
}

export function formatBicNumber(raw: string): { owner: string; serial: string; check: string } {
  const clean = raw.replace(/\s+/g, '').toUpperCase();
  if (/^[A-Z]{4}\d{7}$/.test(clean)) {
    return { owner: clean.slice(0, 4), serial: clean.slice(4, 10), check: clean.slice(10, 11) };
  }
  const owner = clean.slice(0, 4) || 'CNTR';
  const rest = clean.slice(4);
  if (rest.length >= 7 && /^\d+$/.test(rest)) {
    return { owner, serial: rest.slice(0, 6), check: rest.slice(6, 7) };
  }
  return { owner, serial: rest, check: '' };
}

export function containerSpec(size: number) {
  return size >= 40 ? ISO_668.FT40 : ISO_668.FT20;
}

/** Hitung posisi pusat (x, y, z) dalam meter dari koordinat (bay, row, tier) berbasis 1. */
export function slotToWorld(
  bay: number,
  row: number,
  tier: number,
  size: number,
  totalBays: number,
  totalRows: number,
): [number, number, number] {
  const spec = containerSpec(size);
  const bayIndex = Math.max(0, bay - 1);
  const rowIndex = Math.max(0, row - 1);
  const tierIndex = Math.max(0, tier - 1);

  const centerOffsetX = ((totalBays - 1) * ISO_668.BAY_PITCH) / 2;
  const centerOffsetZ = ((totalRows - 1) * ISO_668.ROW_PITCH) / 2;

  // Kontainer 20ft disejajarkan ke ujung kiri bay pad (sisi gerbang) agar rapi & realistis
  const sizeAlignOffset = size >= 40 ? 0 : -(ISO_668.FT40.length - spec.length) / 2;
  const x = bayIndex * ISO_668.BAY_PITCH - centerOffsetX + sizeAlignOffset;
  const y = tierIndex * ISO_668.TIER_PITCH + spec.height / 2;
  const z = rowIndex * ISO_668.ROW_PITCH - centerOffsetZ;
  return [x, y, z];
}
