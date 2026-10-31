import { eq, and, ne, isNull, sql } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { yardBlocks, containers, earlyWarningAlerts } from '../../db/schema.js';

export interface BlockOccupancyStatus {
  blockId: string;
  maxBays: number;
  maxRows: number;
  maxTiers: number;
  capacityTeu: number;
  currentTeu: number;
  occupancyRatio: number;
  warningThresholdRatio: number;
  status: 'NORMAL' | 'WARNING' | 'CRITICAL';
}

const ACTIVE_STATUSES = sql`${containers.status} != 'TRUCK_OUT'`;

/**
 * Evaluasi okupansi satu blok.
 *
 * PENTING: fungsi ini READ-ONLY. Penulisan alert dipisah ke `runEarlyWarningJob`
 * agar setiap GET /api/yard/blocks tidak menghasilkan baris alert baru (bug lama).
 */
export async function evaluateBlockOccupancy(blockId: string): Promise<BlockOccupancyStatus | null> {
  const [block] = await db.select().from(yardBlocks).where(eq(yardBlocks.id, blockId));
  if (!block) return null;

  const rows = await db
    .select({ size: containers.size })
    .from(containers)
    .where(and(eq(containers.assignedBlockId, blockId), ACTIVE_STATUSES));

  // 20ft = 1 TEU, 40ft = 2 TEU
  const currentTeu = rows.reduce((sum, c) => sum + (c.size === 40 ? 2 : 1), 0);
  const occupancyRatio = block.capacityTeu > 0
    ? Number((currentTeu / block.capacityTeu).toFixed(4))
    : 0;

  let status: 'NORMAL' | 'WARNING' | 'CRITICAL' = 'NORMAL';
  if (occupancyRatio >= 0.85) status = 'CRITICAL';
  else if (occupancyRatio >= block.warningThresholdRatio) status = 'WARNING';

  return {
    blockId,
    maxBays: block.maxBays,
    maxRows: block.maxRows,
    maxTiers: block.maxTiers,
    capacityTeu: block.capacityTeu,
    currentTeu,
    occupancyRatio,
    warningThresholdRatio: block.warningThresholdRatio,
    status,
  };
}

export async function evaluateAllBlocks(): Promise<BlockOccupancyStatus[]> {
  const allBlocks = await db.select({ id: yardBlocks.id }).from(yardBlocks);
  const results = await Promise.all(allBlocks.map((b) => evaluateBlockOccupancy(b.id)));
  return results.filter((r): r is BlockOccupancyStatus => r !== null);
}

/**
 * Job EWS: dipanggil interval (bukan per-request).
 * Dedupe: satu alert aktif per (blok, severity). Blok yang kembali NORMAL
 * menutup otomatis alert aktifnya.
 */
export async function runEarlyWarningJob(): Promise<{ created: number; autoResolved: number }> {
  const blocks = await evaluateAllBlocks();
  let created = 0;
  let autoResolved = 0;

  for (const b of blocks) {
    if (b.status === 'NORMAL') {
      const resolved = await db
        .update(earlyWarningAlerts)
        .set({ isResolved: true, resolvedAt: new Date().toISOString() })
        .where(
          and(
            eq(earlyWarningAlerts.blockId, b.blockId),
            eq(earlyWarningAlerts.isResolved, false)
          )
        )
        .returning({ id: earlyWarningAlerts.id });
      autoResolved += resolved.length;
      continue;
    }

    const dedupeKey = `${b.blockId}:${b.status}`;
    const existing = await db
      .select({ id: earlyWarningAlerts.id })
      .from(earlyWarningAlerts)
      .where(and(eq(earlyWarningAlerts.dedupeKey, dedupeKey), eq(earlyWarningAlerts.isResolved, false)));

    if (existing.length > 0) continue;

    const pct = (b.occupancyRatio * 100).toFixed(1);
    await db
      .insert(earlyWarningAlerts)
      .values({
        blockId: b.blockId,
        currentOccupancyRatio: b.occupancyRatio,
        severity: b.status,
        message: `Okupansi ${b.blockId} mencapai ${pct}% (${b.currentTeu}/${b.capacityTeu} TEU). Ambang aman terlampaui.`,
        dedupeKey,
        isResolved: false,
      })
      .onConflictDoUpdate({
        target: earlyWarningAlerts.dedupeKey,
        set: {
          currentOccupancyRatio: b.occupancyRatio,
          message: `Okupansi ${b.blockId} mencapai ${pct}% (${b.currentTeu}/${b.capacityTeu} TEU). Ambang aman terlampaui.`,
          isResolved: false,
          resolvedAt: null,
        },
      });
    created += 1;
  }

  return { created, autoResolved };
}

export async function resolveAlert(id: number): Promise<boolean> {
  const rows = await db
    .update(earlyWarningAlerts)
    .set({ isResolved: true, resolvedAt: new Date().toISOString() })
    .where(and(eq(earlyWarningAlerts.id, id), eq(earlyWarningAlerts.isResolved, false)))
    .returning({ id: earlyWarningAlerts.id });
  return rows.length > 0;
}
