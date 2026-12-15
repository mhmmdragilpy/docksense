import { eq, and, ne, inArray } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { yardBlocks, containers, earlyWarningAlerts } from '../../db/schema.js';

export type BlockEwsStatus = 'NORMAL' | 'WARNING' | 'CRITICAL' | 'OVERFLOW';

export interface BlockOccupancyStatus {
  blockId: string;
  maxBays: number;
  maxRows: number;
  maxTiers: number;
  capacityTeu: number;
  currentTeu: number;
  stackedContainers: number;
  queuedContainers: number;
  queuedTeu: number;
  preArrivalContainers: number;
  preArrivalTeu: number;
  demandTeu: number;
  occupancyRatio: number;
  demandRatio: number;
  warningThresholdRatio: number;
  status: BlockEwsStatus;
}

const PHYSICAL_STATUSES = ['STACKED', 'DISCHARGED'] as const;

/**
 * Evaluasi okupansi satu blok secara READ-ONLY.
 * Memisahkan kontainer fisik di lapangan (`STACKED`/`DISCHARGED`) dari gelombang pra-kedatangan
 * (`PRE_ARRIVAL`) dan antrean overflow (`QUEUED`) agar EWS reaktif & proyektif jujur.
 */
export async function evaluateBlockOccupancy(blockId: string): Promise<BlockOccupancyStatus | null> {
  const [block] = await db.select().from(yardBlocks).where(eq(yardBlocks.id, blockId));
  if (!block) return null;

  const physicalRows = await db
    .select({ size: containers.size })
    .from(containers)
    .where(and(eq(containers.assignedBlockId, blockId), inArray(containers.status, [...PHYSICAL_STATUSES])));

  const queuedRows = await db
    .select({ size: containers.size })
    .from(containers)
    .where(and(eq(containers.status, 'QUEUED'), eq(containers.preferredBlockId, blockId)));

  const preArrivalRows = await db
    .select({ size: containers.size, assignedBlockId: containers.assignedBlockId, preferredBlockId: containers.preferredBlockId })
    .from(containers)
    .where(eq(containers.status, 'PRE_ARRIVAL'));

  const preInBlock = preArrivalRows.filter(
    (r) => r.preferredBlockId === blockId || (!r.preferredBlockId && r.assignedBlockId === blockId),
  );

  const teuOf = (rows: Array<{ size: number }>) => rows.reduce((sum, c) => sum + (c.size >= 40 ? 2 : 1), 0);

  const currentTeu = teuOf(physicalRows);
  const queuedTeu = teuOf(queuedRows);
  const preArrivalTeu = teuOf(preInBlock);
  const demandTeu = currentTeu + queuedTeu;

  const occupancyRatio = block.capacityTeu > 0 ? Number((currentTeu / block.capacityTeu).toFixed(4)) : 0;
  const demandRatio = block.capacityTeu > 0 ? Number((demandTeu / block.capacityTeu).toFixed(4)) : 0;

  let status: BlockEwsStatus = 'NORMAL';
  if (queuedRows.length > 0 || occupancyRatio > 1.0) status = 'OVERFLOW';
  else if (occupancyRatio >= 0.85) status = 'CRITICAL';
  else if (occupancyRatio >= block.warningThresholdRatio) status = 'WARNING';

  return {
    blockId,
    maxBays: block.maxBays,
    maxRows: block.maxRows,
    maxTiers: block.maxTiers,
    capacityTeu: block.capacityTeu,
    currentTeu,
    stackedContainers: physicalRows.length,
    queuedContainers: queuedRows.length,
    queuedTeu,
    preArrivalContainers: preInBlock.length,
    preArrivalTeu,
    demandTeu,
    occupancyRatio,
    demandRatio,
    warningThresholdRatio: block.warningThresholdRatio,
    status,
  };
}

export async function evaluateAllBlocks(): Promise<BlockOccupancyStatus[]> {
  const allBlocks = await db.select().from(yardBlocks);
  const allActive = await db
    .select({
      size: containers.size,
      status: containers.status,
      assignedBlockId: containers.assignedBlockId,
      preferredBlockId: containers.preferredBlockId,
    })
    .from(containers)
    .where(ne(containers.status, 'TRUCK_OUT'));

  const byBlock = new Map<
    string,
    {
      currentTeu: number;
      stackedContainers: number;
      queuedContainers: number;
      queuedTeu: number;
      preArrivalContainers: number;
      preArrivalTeu: number;
    }
  >();

  for (const b of allBlocks) {
    byBlock.set(b.id, {
      currentTeu: 0,
      stackedContainers: 0,
      queuedContainers: 0,
      queuedTeu: 0,
      preArrivalContainers: 0,
      preArrivalTeu: 0,
    });
  }

  const fallbackBlockId = allBlocks[0]?.id;
  for (const c of allActive) {
    const teu = c.size >= 40 ? 2 : 1;
    if (c.status === 'STACKED' || c.status === 'DISCHARGED') {
      if (c.assignedBlockId && byBlock.has(c.assignedBlockId)) {
        const s = byBlock.get(c.assignedBlockId)!;
        s.currentTeu += teu;
        s.stackedContainers += 1;
      }
    } else if (c.status === 'QUEUED') {
      const target = (c.preferredBlockId && byBlock.has(c.preferredBlockId) ? c.preferredBlockId : fallbackBlockId);
      if (target && byBlock.has(target)) {
        const s = byBlock.get(target)!;
        s.queuedContainers += 1;
        s.queuedTeu += teu;
      }
    } else if (c.status === 'PRE_ARRIVAL') {
      const target = c.preferredBlockId ?? c.assignedBlockId;
      if (target && byBlock.has(target)) {
        const s = byBlock.get(target)!;
        s.preArrivalContainers += 1;
        s.preArrivalTeu += teu;
      }
    }
  }

  return allBlocks.map((b) => {
    const s = byBlock.get(b.id)!;
    const demandTeu = s.currentTeu + s.queuedTeu;
    const occupancyRatio = b.capacityTeu > 0 ? Number((s.currentTeu / b.capacityTeu).toFixed(4)) : 0;
    const demandRatio = b.capacityTeu > 0 ? Number((demandTeu / b.capacityTeu).toFixed(4)) : 0;

    let status: BlockEwsStatus = 'NORMAL';
    if (s.queuedContainers > 0 || occupancyRatio > 1.0) status = 'OVERFLOW';
    else if (occupancyRatio >= 0.85) status = 'CRITICAL';
    else if (occupancyRatio >= b.warningThresholdRatio) status = 'WARNING';

    return {
      blockId: b.id,
      maxBays: b.maxBays,
      maxRows: b.maxRows,
      maxTiers: b.maxTiers,
      capacityTeu: b.capacityTeu,
      currentTeu: s.currentTeu,
      stackedContainers: s.stackedContainers,
      queuedContainers: s.queuedContainers,
      queuedTeu: s.queuedTeu,
      preArrivalContainers: s.preArrivalContainers,
      preArrivalTeu: s.preArrivalTeu,
      demandTeu,
      occupancyRatio,
      demandRatio,
      warningThresholdRatio: b.warningThresholdRatio,
      status,
    };
  });
}

/**
 * Job EWS Reaktif: dipanggil sinkron saat batch ingest / reassign / perubahan kapasitas & periodik.
 * Dedupe: satu alert aktif per blok. Otomatis menutup alert tingkat lama saat naik/turun severity.
 */
export async function runEarlyWarningJob(): Promise<{ created: number; autoResolved: number; activeBlocks: string[] }> {
  const blocks = await evaluateAllBlocks();
  let created = 0;
  let autoResolved = 0;
  const activeBlocks: string[] = [];
  const now = new Date().toISOString();

  for (const b of blocks) {
    if (b.status === 'NORMAL') {
      const resolved = await db
        .update(earlyWarningAlerts)
        .set({ isResolved: true, resolvedAt: now })
        .where(
          and(
            eq(earlyWarningAlerts.blockId, b.blockId),
            eq(earlyWarningAlerts.detectionMode, 'reactive'),
            eq(earlyWarningAlerts.isResolved, false),
          ),
        )
        .returning({ id: earlyWarningAlerts.id });
      autoResolved += resolved.length;
      continue;
    }

    activeBlocks.push(b.blockId);
    const dedupeKey = `${b.blockId}:${b.status}`;

    // Tutup alert reaktif tingkat lain di blok yang sama (misal WARNING lama saat eskalasi ke CRITICAL/OVERFLOW)
    const superseded = await db
      .update(earlyWarningAlerts)
      .set({ isResolved: true, resolvedAt: now })
      .where(
        and(
          eq(earlyWarningAlerts.blockId, b.blockId),
          eq(earlyWarningAlerts.detectionMode, 'reactive'),
          eq(earlyWarningAlerts.isResolved, false),
          ne(earlyWarningAlerts.dedupeKey, dedupeKey),
        ),
      )
      .returning({ id: earlyWarningAlerts.id });
    autoResolved += superseded.length;

    const pct = (b.occupancyRatio * 100).toFixed(1);
    const demandPct = (b.demandRatio * 100).toFixed(1);
    const message =
      b.status === 'OVERFLOW'
        ? `OVERFLOW Blok ${b.blockId}: okupansi fisik ${pct}% (${b.currentTeu}/${b.capacityTeu} TEU), total permintaan ${demandPct}% dengan ${b.queuedContainers} kontainer (${b.queuedTeu} TEU) masuk Daftar Antrean Overflow.`
        : `Okupansi Blok ${b.blockId} mencapai ${pct}% (${b.currentTeu}/${b.capacityTeu} TEU). Ambang aman ${(b.warningThresholdRatio * 100).toFixed(0)}% terlampaui.`;

    const existing = await db
      .select({ id: earlyWarningAlerts.id })
      .from(earlyWarningAlerts)
      .where(and(eq(earlyWarningAlerts.dedupeKey, dedupeKey), eq(earlyWarningAlerts.isResolved, false)));

    await db
      .insert(earlyWarningAlerts)
      .values({
        blockId: b.blockId,
        currentOccupancyRatio: b.occupancyRatio,
        severity: b.status,
        message,
        queuedContainers: b.queuedContainers,
        queuedTeu: b.queuedTeu,
        detectionMode: 'reactive',
        dedupeKey,
        isResolved: false,
        triggeredAt: now,
      })
      .onConflictDoUpdate({
        target: earlyWarningAlerts.dedupeKey,
        set: {
          currentOccupancyRatio: b.occupancyRatio,
          severity: b.status,
          message,
          queuedContainers: b.queuedContainers,
          queuedTeu: b.queuedTeu,
          detectionMode: 'reactive',
          isResolved: false,
          resolvedAt: null,
          triggeredAt: now,
        },
      });

    if (existing.length === 0) created += 1;
  }

  return { created, autoResolved, activeBlocks };
}

export async function resolveAlert(id: number): Promise<boolean> {
  const rows = await db
    .update(earlyWarningAlerts)
    .set({ isResolved: true, resolvedAt: new Date().toISOString() })
    .where(and(eq(earlyWarningAlerts.id, id), eq(earlyWarningAlerts.isResolved, false)))
    .returning({ id: earlyWarningAlerts.id });
  return rows.length > 0;
}
