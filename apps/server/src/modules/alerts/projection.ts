/**
 * Proyeksi EWS okupansi blok H jam ke depan.
 *
 * Dasar: `services/ml-engine/ews_v3.py` (mode `dwell`) — menggabungkan estimasi
 * keberangkatan dari kuantil LightGBM dengan gelombang masuk nyata (`PRE_ARRIVAL` + `QUEUED`):
 *
 *   projectedTeu(b, H) = max(0, currentTeu - expectedDepartures(H))
 *                      + Σ_{j ∈ incoming(b, H)} teu_j · (1 - P(keluar_j ≤ H))
 *
 * `currentTeu` hanya menghitung kontainer fisik di lapangan (`STACKED`/`DISCHARGED`).
 * Kontainer berstatus `PRE_ARRIVAL` (jadwal BAPLIE masuk) dan `QUEUED` (antrean overflow)
 * masuk ke `incomingTeu(b, H)` sehingga `rising = projectedRatio > currentRatio` bekerja jujur
 * tanpa memalsukan jadwal keberangkatan.
 */

import { and, eq, ne } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { containers, earlyWarningAlerts, yardBlocks } from '../../db/schema.js';
import type { BlockEwsStatus } from './engine.js';

export interface BlockProjection {
  blockId: string;
  horizonHours: number;
  capacityTeu: number;
  warningThresholdRatio: number;
  currentTeu: number;
  currentRatio: number;
  projectedTeu: number;
  projectedRatio: number;
  /** TEU diperkirakan keluar sebelum H jam — pengurang proyeksi. */
  expectedDepartures: number;
  /** TEU gelombang masuk nyata (PRE_ARRIVAL + QUEUED) yang membidik blok ini. */
  incomingTeu: number;
  incomingContainers: number;
  queuedContainers: number;
  queuedTeu: number;
  /** Jumlah kontainer di yard yang belum punya prediksi ML (semua kuantil null). */
  unpredictedContainers: number;
  status: BlockEwsStatus;
  /** True bila proyeksi okupansi benar-benar naik dibanding sekarang. */
  rising: boolean;
}

const EXIT_PROBABILITY = { certain: 1, likely: 0.75, possible: 0.25, unlikely: 0 } as const;

/** P(keluar sebelum H) dari kuantil prediksi LightGBM. */
export function exitProbability(
  q25: number | null,
  q50: number | null,
  q90: number | null,
  horizonHours: number,
): number {
  if (q90 != null && q90 <= horizonHours) return EXIT_PROBABILITY.certain;
  if (q50 != null && q50 <= horizonHours) return EXIT_PROBABILITY.likely;
  if (q25 != null && q25 <= horizonHours) return EXIT_PROBABILITY.possible;
  return EXIT_PROBABILITY.unlikely;
}

const statusOf = (ratio: number, warn: number, queuedCount = 0): BlockEwsStatus =>
  ratio > 1.0 || queuedCount > 0
    ? 'OVERFLOW'
    : ratio >= 0.85
      ? 'CRITICAL'
      : ratio >= warn
        ? 'WARNING'
        : 'NORMAL';

export async function projectBlocks(horizonHours = 6): Promise<BlockProjection[]> {
  const blocks = await db.select().from(yardBlocks);
  const rows = await db
    .select({
      size: containers.size,
      status: containers.status,
      blockId: containers.assignedBlockId,
      preferredBlockId: containers.preferredBlockId,
      q25: containers.predictedP25Hours,
      q50: containers.predictedDwellHours,
      p90: containers.predictedP90Hours,
    })
    .from(containers)
    .where(ne(containers.status, 'TRUCK_OUT'));

  const fallbackBlockId = blocks[0]?.id;

  return blocks.map((b) => {
    let currentTeu = 0;
    let expectedDepartures = 0;
    let incomingTeu = 0;
    let incomingContainers = 0;
    let queuedContainers = 0;
    let queuedTeu = 0;
    let unpredictedContainers = 0;

    for (const r of rows) {
      const teu = r.size >= 40 ? 2 : 1;
      if ((r.status === 'STACKED' || r.status === 'DISCHARGED') && r.blockId === b.id) {
        currentTeu += teu;
        if (r.q25 == null && r.q50 == null && r.p90 == null) unpredictedContainers += 1;
        expectedDepartures += teu * exitProbability(r.q25, r.q50, r.p90, horizonHours);
      } else if (r.status === 'QUEUED') {
        const target = r.preferredBlockId ?? fallbackBlockId;
        if (target === b.id) {
          queuedContainers += 1;
          queuedTeu += teu;
          incomingContainers += 1;
          incomingTeu += teu * (1 - exitProbability(r.q25, r.q50, r.p90, horizonHours));
        }
      } else if (r.status === 'PRE_ARRIVAL') {
        const target = r.preferredBlockId ?? r.blockId;
        if (target === b.id) {
          incomingContainers += 1;
          incomingTeu += teu * (1 - exitProbability(r.q25, r.q50, r.p90, horizonHours));
        }
      }
    }

    const netBase = Math.max(0, currentTeu - expectedDepartures);
    const projectedTeu = Math.round((netBase + incomingTeu) * 100) / 100;
    const currentRatio = b.capacityTeu > 0 ? Number((currentTeu / b.capacityTeu).toFixed(4)) : 0;
    const projectedRatio = b.capacityTeu > 0 ? Number((projectedTeu / b.capacityTeu).toFixed(4)) : 0;

    return {
      blockId: b.id,
      horizonHours,
      capacityTeu: b.capacityTeu,
      warningThresholdRatio: b.warningThresholdRatio,
      currentTeu,
      currentRatio,
      projectedTeu,
      projectedRatio,
      expectedDepartures: Math.round(expectedDepartures * 100) / 100,
      incomingTeu: Math.round(incomingTeu * 100) / 100,
      incomingContainers,
      queuedContainers,
      queuedTeu,
      unpredictedContainers,
      status: statusOf(projectedRatio, b.warningThresholdRatio, queuedContainers),
      rising: projectedRatio > currentRatio + 0.001,
    };
  });
}

export interface ProjectedRunResult {
  created: number;
  autoResolved: number;
  evaluated: number;
  horizonHours: number;
  blocks: Array<Pick<BlockProjection, 'blockId' | 'status' | 'currentRatio' | 'projectedRatio' | 'incomingTeu'>>;
  degraded: boolean;
}

/**
 * Simpan alert proyektif untuk blok yang belum menembus ambang sekarang
 * tetapi diproyeksikan naik menembus ambang dalam H jam karena gelombang masuk nyata.
 */
export async function runProjectedWarningJob(horizonHours = 6): Promise<ProjectedRunResult> {
  const projections = await projectBlocks(horizonHours);
  const active = await db
    .select({ blockId: earlyWarningAlerts.blockId, severity: earlyWarningAlerts.severity })
    .from(earlyWarningAlerts)
    .where(
      and(
        eq(earlyWarningAlerts.isResolved, false),
        eq(earlyWarningAlerts.detectionMode, 'reactive'),
      ),
    );
  const reactiveBlocks = new Set(active.map((a) => a.blockId));

  let created = 0;
  let autoResolved = 0;
  const flagged: ProjectedRunResult['blocks'] = [];
  const now = new Date().toISOString();

  for (const p of projections) {
    const dedupeKey = `${p.blockId}:PROJECTED:${p.status}`;
    const currentlySafe = p.currentRatio < p.warningThresholdRatio;
    const worthWarning = p.status !== 'NORMAL' && p.rising && currentlySafe && !reactiveBlocks.has(p.blockId);

    if (!worthWarning) {
      const closed = await db
        .update(earlyWarningAlerts)
        .set({ isResolved: true, resolvedAt: now })
        .where(
          and(
            eq(earlyWarningAlerts.blockId, p.blockId),
            eq(earlyWarningAlerts.detectionMode, 'projected'),
            eq(earlyWarningAlerts.isResolved, false),
          ),
        )
        .returning({ id: earlyWarningAlerts.id });
      autoResolved += closed.length;
      continue;
    }

    // Tutup alert proyektif tingkat lama di blok yang sama
    const superseded = await db
      .update(earlyWarningAlerts)
      .set({ isResolved: true, resolvedAt: now })
      .where(
        and(
          eq(earlyWarningAlerts.blockId, p.blockId),
          eq(earlyWarningAlerts.detectionMode, 'projected'),
          eq(earlyWarningAlerts.isResolved, false),
          ne(earlyWarningAlerts.dedupeKey, dedupeKey),
        ),
      )
      .returning({ id: earlyWarningAlerts.id });
    autoResolved += superseded.length;

    const pct = (ratio: number) => (ratio * 100).toFixed(1);
    const message =
      `Proyeksi +${p.horizonHours}j Blok ${p.blockId}: okupansi naik ${pct(p.currentRatio)}% → ${pct(p.projectedRatio)}% ` +
      `(${p.projectedTeu}/${p.capacityTeu} TEU; +${p.incomingTeu} TEU masuk dari ${p.incomingContainers} kontainer, ±${p.expectedDepartures} TEU keluar).`;

    const existing = await db
      .select({ id: earlyWarningAlerts.id })
      .from(earlyWarningAlerts)
      .where(and(eq(earlyWarningAlerts.dedupeKey, dedupeKey), eq(earlyWarningAlerts.isResolved, false)));

    await db
      .insert(earlyWarningAlerts)
      .values({
        blockId: p.blockId,
        currentOccupancyRatio: p.currentRatio,
        projectedOccupancyRatio: p.projectedRatio,
        projectionHorizonHours: p.horizonHours,
        detectionMode: 'projected',
        severity: p.status,
        message,
        queuedContainers: p.queuedContainers,
        queuedTeu: p.queuedTeu,
        dedupeKey,
        isResolved: false,
        triggeredAt: now,
      })
      .onConflictDoUpdate({
        target: earlyWarningAlerts.dedupeKey,
        set: {
          currentOccupancyRatio: p.currentRatio,
          projectedOccupancyRatio: p.projectedRatio,
          projectionHorizonHours: p.horizonHours,
          severity: p.status,
          message,
          queuedContainers: p.queuedContainers,
          queuedTeu: p.queuedTeu,
          isResolved: false,
          resolvedAt: null,
          triggeredAt: now,
        },
      });

    if (existing.length === 0) created += 1;
    flagged.push({
      blockId: p.blockId,
      status: p.status,
      currentRatio: p.currentRatio,
      projectedRatio: p.projectedRatio,
      incomingTeu: p.incomingTeu,
    });
  }

  const degraded = projections.some((p) => p.unpredictedContainers > 0);
  return { created, autoResolved, evaluated: projections.length, horizonHours, blocks: flagged, degraded };
}
