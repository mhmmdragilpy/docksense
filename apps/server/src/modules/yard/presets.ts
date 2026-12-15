import { eq } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { yardBlocks } from '../../db/schema.js';

export type CapacityPresetId = 'mendeley_calibrated' | 'demo_tight' | 'legacy_full';

export interface YardBlockSpec {
  id: string;
  maxBays: number;
  maxRows: number;
  maxTiers: number;
  capacityTeu: number;
  warningThresholdRatio: number;
}

export interface CapacityPresetMeta {
  id: CapacityPresetId;
  label: string;
  description: string;
  totalCapacityTeu: number;
  blocks: YardBlockSpec[];
}

/**
 * Kalibrasi kapasitas 10 blok impor DRY berdasarkan puncak okupansi riil dataset Mendeley
 * (services/ml-engine/artifacts/ews_eval.json, total puncak 5.513 TEU -> geometri RTG 6 row x 4 tier = 5.592 TEU).
 */
export const MENDELEY_CALIBRATED_BLOCKS: YardBlockSpec[] = [
  { id: 'I', maxBays: 34, maxRows: 6, maxTiers: 4, capacityTeu: 816, warningThresholdRatio: 0.75 },
  { id: 'J', maxBays: 36, maxRows: 6, maxTiers: 4, capacityTeu: 864, warningThresholdRatio: 0.75 },
  { id: 'K', maxBays: 35, maxRows: 6, maxTiers: 4, capacityTeu: 840, warningThresholdRatio: 0.75 },
  { id: 'L', maxBays: 32, maxRows: 6, maxTiers: 4, capacityTeu: 768, warningThresholdRatio: 0.75 },
  { id: 'M', maxBays: 29, maxRows: 6, maxTiers: 4, capacityTeu: 696, warningThresholdRatio: 0.75 },
  { id: 'O', maxBays: 20, maxRows: 6, maxTiers: 4, capacityTeu: 480, warningThresholdRatio: 0.75 },
  { id: 'N', maxBays: 18, maxRows: 6, maxTiers: 4, capacityTeu: 432, warningThresholdRatio: 0.75 },
  { id: 'P', maxBays: 16, maxRows: 6, maxTiers: 4, capacityTeu: 384, warningThresholdRatio: 0.75 },
  { id: 'YY', maxBays: 7, maxRows: 6, maxTiers: 4, capacityTeu: 168, warningThresholdRatio: 0.75 },
  { id: 'Z', maxBays: 6, maxRows: 6, maxTiers: 4, capacityTeu: 144, warningThresholdRatio: 0.75 },
];

/**
 * Skala ketat khusus demonstrasi uji over-capacity & EWS menggunakan batch kecil (50-300 kontainer).
 */
export const DEMO_TIGHT_BLOCKS: YardBlockSpec[] = [
  { id: 'I', maxBays: 8, maxRows: 6, maxTiers: 4, capacityTeu: 120, warningThresholdRatio: 0.75 },
  { id: 'J', maxBays: 8, maxRows: 6, maxTiers: 4, capacityTeu: 120, warningThresholdRatio: 0.75 },
  { id: 'K', maxBays: 8, maxRows: 6, maxTiers: 4, capacityTeu: 120, warningThresholdRatio: 0.75 },
  { id: 'L', maxBays: 8, maxRows: 6, maxTiers: 4, capacityTeu: 120, warningThresholdRatio: 0.75 },
  { id: 'M', maxBays: 7, maxRows: 6, maxTiers: 4, capacityTeu: 108, warningThresholdRatio: 0.75 },
  { id: 'O', maxBays: 6, maxRows: 6, maxTiers: 4, capacityTeu: 96, warningThresholdRatio: 0.75 },
  { id: 'N', maxBays: 6, maxRows: 6, maxTiers: 4, capacityTeu: 96, warningThresholdRatio: 0.75 },
  { id: 'P', maxBays: 6, maxRows: 6, maxTiers: 4, capacityTeu: 96, warningThresholdRatio: 0.75 },
  { id: 'YY', maxBays: 4, maxRows: 6, maxTiers: 4, capacityTeu: 64, warningThresholdRatio: 0.75 },
  { id: 'Z', maxBays: 4, maxRows: 6, maxTiers: 4, capacityTeu: 64, warningThresholdRatio: 0.75 },
];

/**
 * Kapasitas teoretis terminal penuh (semua tipe kontainer: impor + ekspor + reefer + kosong).
 */
export const LEGACY_FULL_BLOCKS: YardBlockSpec[] = [
  { id: 'I', maxBays: 40, maxRows: 12, maxTiers: 4, capacityTeu: 1920, warningThresholdRatio: 0.75 },
  { id: 'J', maxBays: 40, maxRows: 12, maxTiers: 4, capacityTeu: 1920, warningThresholdRatio: 0.75 },
  { id: 'K', maxBays: 36, maxRows: 12, maxTiers: 4, capacityTeu: 1728, warningThresholdRatio: 0.75 },
  { id: 'L', maxBays: 36, maxRows: 12, maxTiers: 4, capacityTeu: 1728, warningThresholdRatio: 0.75 },
  { id: 'M', maxBays: 32, maxRows: 12, maxTiers: 4, capacityTeu: 1536, warningThresholdRatio: 0.75 },
  { id: 'O', maxBays: 32, maxRows: 10, maxTiers: 4, capacityTeu: 1280, warningThresholdRatio: 0.75 },
  { id: 'P', maxBays: 28, maxRows: 10, maxTiers: 4, capacityTeu: 1120, warningThresholdRatio: 0.75 },
  { id: 'N', maxBays: 24, maxRows: 10, maxTiers: 4, capacityTeu: 960, warningThresholdRatio: 0.75 },
  { id: 'Z', maxBays: 20, maxRows: 8, maxTiers: 4, capacityTeu: 640, warningThresholdRatio: 0.75 },
  { id: 'YY', maxBays: 16, maxRows: 8, maxTiers: 4, capacityTeu: 512, warningThresholdRatio: 0.75 },
];

const sumTeu = (blocks: YardBlockSpec[]) => blocks.reduce((s, b) => s + b.capacityTeu, 0);

export const CAPACITY_PRESETS: Record<CapacityPresetId, CapacityPresetMeta> = {
  mendeley_calibrated: {
    id: 'mendeley_calibrated',
    label: 'Kalibrasi Mendeley DRY (5.592 TEU)',
    description: 'Geometri RTG 6×4 terkalibrasi terhadap puncak okupansi historis 10 blok impor DRY dataset Mendeley (5.513 TEU).',
    totalCapacityTeu: sumTeu(MENDELEY_CALIBRATED_BLOCKS),
    blocks: MENDELEY_CALIBRATED_BLOCKS,
  },
  demo_tight: {
    id: 'demo_tight',
    label: 'Mode Uji Ketat / Demo EWS (1.004 TEU)',
    description: 'Kapasitas ringkas (~96–120 TEU/blok) agar batch 50–300 kontainer langsung memicu WASPADA, KRITIS, dan Antrean Overflow.',
    totalCapacityTeu: sumTeu(DEMO_TIGHT_BLOCKS),
    blocks: DEMO_TIGHT_BLOCKS,
  },
  legacy_full: {
    id: 'legacy_full',
    label: 'Terminal Penuh Teoretis (13.344 TEU)',
    description: 'Kapasitas penuh seluruh terminal (mencakup impor, ekspor, reefer, dan empty di luar skop DRY).',
    totalCapacityTeu: sumTeu(LEGACY_FULL_BLOCKS),
    blocks: LEGACY_FULL_BLOCKS,
  },
};

export async function applyCapacityPreset(presetId: CapacityPresetId): Promise<CapacityPresetMeta> {
  const preset = CAPACITY_PRESETS[presetId];
  await db.transaction(async (tx) => {
    for (const b of preset.blocks) {
      const existing = await tx.select({ id: yardBlocks.id }).from(yardBlocks).where(eq(yardBlocks.id, b.id));
      if (existing.length > 0) {
        await tx
          .update(yardBlocks)
          .set({
            maxBays: b.maxBays,
            maxRows: b.maxRows,
            maxTiers: b.maxTiers,
            capacityTeu: b.capacityTeu,
            warningThresholdRatio: b.warningThresholdRatio,
          })
          .where(eq(yardBlocks.id, b.id));
      } else {
        await tx.insert(yardBlocks).values(b);
      }
    }
  });
  return preset;
}

export function detectActivePreset(blocks: Array<{ id: string; capacityTeu: number }>): CapacityPresetId | 'custom' {
  const total = blocks.reduce((s, b) => s + b.capacityTeu, 0);
  if (total === CAPACITY_PRESETS.mendeley_calibrated.totalCapacityTeu) return 'mendeley_calibrated';
  if (total === CAPACITY_PRESETS.demo_tight.totalCapacityTeu) return 'demo_tight';
  if (total === CAPACITY_PRESETS.legacy_full.totalCapacityTeu) return 'legacy_full';
  return 'custom';
}
