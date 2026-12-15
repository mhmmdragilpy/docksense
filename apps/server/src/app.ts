import Fastify from 'fastify';
import cors from '@fastify/cors';
import { db, ensureSchema } from './db/index.js';
import { yardBlocks, containers, earlyWarningAlerts } from './db/schema.js';
import {
  evaluateAllBlocks,
  evaluateBlockOccupancy,
  runEarlyWarningJob,
  resolveAlert,
} from './modules/alerts/engine.js';
import { projectBlocks, runProjectedWarningJob } from './modules/alerts/projection.js';
import { mlRoutes } from './modules/ml/routes.js';
import { resolveCompanyName } from './modules/simulation/planner.js';
import {
  CAPACITY_PRESETS,
  MENDELEY_CALIBRATED_BLOCKS,
  applyCapacityPreset,
  detectActivePreset,
} from './modules/yard/presets.js';
import { eq, desc, asc, or, isNull, and, inArray } from 'drizzle-orm';
import { z } from 'zod';

export const app = Fastify({
  logger: { level: process.env.LOG_LEVEL ?? 'info' },
  bodyLimit: 16 * 1024 * 1024, // 16 MiB untuk batch manifes nyata hingga 5.000 kontainer
});

await app.register(cors, { origin: true });

// Zod gagal validasi = input klien salah (400), bukan 500. Wajib diperiksa sebelum error plugin lain.
app.setErrorHandler((error, _request, reply) => {
  if (error instanceof z.ZodError) {
    return reply.status(400).send({ success: false, error: 'invalid_request', issues: error.issues });
  }
  return reply.send(error);
});

await app.register(mlRoutes);

app.get('/health', async () => ({
  status: 'ok',
  service: 'docksense-core-api',
  timestamp: new Date().toISOString(),
}));

// Master yard blocks & occupancy (read-only)
app.get('/api/yard/blocks', async () => {
  const data = await evaluateAllBlocks();
  return {
    success: true,
    activePreset: detectActivePreset(data.map((b) => ({ id: b.blockId, capacityTeu: b.capacityTeu }))),
    totalCapacityTeu: data.reduce((s, b) => s + b.capacityTeu, 0),
    totalCurrentTeu: data.reduce((s, b) => s + b.currentTeu, 0),
    totalQueuedContainers: data.reduce((s, b) => s + b.queuedContainers, 0),
    totalQueuedTeu: data.reduce((s, b) => s + b.queuedTeu, 0),
    data,
  };
});

// Preset kapasitas yard (Kalibrasi Mendeley 5.592 TEU | Mode Uji Ketat 1.004 TEU | Terminal Penuh 13.344 TEU)
app.get('/api/yard/capacity-presets', async () => {
  const blocks = await db.select().from(yardBlocks);
  const activePreset = detectActivePreset(blocks);
  return {
    success: true,
    activePreset,
    presets: Object.values(CAPACITY_PRESETS).map((p) => ({
      id: p.id,
      label: p.label,
      description: p.description,
      totalCapacityTeu: p.totalCapacityTeu,
      blockCount: p.blocks.length,
    })),
  };
});

app.post('/api/yard/capacity-preset', async (request) => {
  const { presetId } = z
    .object({
      presetId: z.enum(['mendeley_calibrated', 'demo_tight', 'legacy_full']),
    })
    .parse(request.body ?? {});

  const applied = await applyCapacityPreset(presetId);
  const reactive = await runEarlyWarningJob();
  const projected = await runProjectedWarningJob(6);
  const blocks = await evaluateAllBlocks();
  return {
    success: true,
    activePreset: applied.id,
    label: applied.label,
    totalCapacityTeu: applied.totalCapacityTeu,
    blocks,
    ews: { reactive, projected },
  };
});

app.patch('/api/yard/blocks/:id/capacity', async (request, reply) => {
  const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
  const body = z
    .object({
      capacityTeu: z.coerce.number().int().min(8).max(5000),
      maxBays: z.coerce.number().int().min(2).max(120).optional(),
      maxRows: z.coerce.number().int().min(2).max(20).optional(),
      maxTiers: z.coerce.number().int().min(2).max(6).optional(),
      warningThresholdRatio: z.coerce.number().min(0.4).max(0.95).optional(),
    })
    .parse(request.body ?? {});

  const [existing] = await db.select().from(yardBlocks).where(eq(yardBlocks.id, id));
  if (!existing) return reply.status(404).send({ success: false, error: `Blok ${id} tidak ditemukan` });

  const nextRows = body.maxRows ?? existing.maxRows;
  const nextTiers = body.maxTiers ?? existing.maxTiers;
  const nextBays =
    body.maxBays ?? Math.max(2, Math.ceil(body.capacityTeu / Math.max(1, nextRows * nextTiers)));

  await db
    .update(yardBlocks)
    .set({
      capacityTeu: body.capacityTeu,
      maxBays: nextBays,
      maxRows: nextRows,
      maxTiers: nextTiers,
      warningThresholdRatio: body.warningThresholdRatio ?? existing.warningThresholdRatio,
    })
    .where(eq(yardBlocks.id, id));

  const reactive = await runEarlyWarningJob();
  const projected = await runProjectedWarningJob(6);
  const updated = await evaluateBlockOccupancy(id);
  return { success: true, data: updated, ews: { reactive, projected } };
});

// Daftar Antrean Overflow Persisten (kontainer berstatus QUEUED atau unassigned)
app.get('/api/yard/queue', async (request) => {
  const { block } = z.object({ block: z.string().optional() }).parse(request.query ?? {});
  const rows = await db
    .select()
    .from(containers)
    .where(or(eq(containers.status, 'QUEUED'), and(isNull(containers.assignedBlockId), eq(containers.status, 'PRE_ARRIVAL'))))
    .orderBy(asc(containers.queuedAt), asc(containers.arrivalAt), asc(containers.id));

  const queuedOnly = rows.filter((r) => r.status === 'QUEUED' || r.queuedAt != null || r.queueReason != null);
  const filtered = block ? queuedOnly.filter((r) => r.preferredBlockId === block) : queuedOnly;

  const byBlock: Record<string, { count: number; teu: number }> = {};
  const data = filtered.map((r, idx) => {
    const teu = r.size >= 40 ? 2 : 1;
    const pref = r.preferredBlockId ?? 'I';
    byBlock[pref] = {
      count: (byBlock[pref]?.count ?? 0) + 1,
      teu: (byBlock[pref]?.teu ?? 0) + teu,
    };
    const code = (r.shippingLine ?? r.containerNumber.slice(0, 4)).trim().toUpperCase().slice(0, 4);
    return {
      queuePosition: idx + 1,
      id: r.id,
      containerNumber: r.containerNumber,
      shippingLine: code,
      companyName: resolveCompanyName(code),
      size: r.size,
      teu,
      isoCode: r.isoCode,
      ctrType: r.ctrType ?? 'DRY',
      predictedDwellHours: r.predictedDwellHours,
      cluster: r.kprotoZone ?? r.predictedCluster ?? 'MEDIUM',
      preferredBlockId: pref,
      arrivalAt: r.arrivalAt ?? r.createdAt,
      queuedAt: r.queuedAt ?? r.createdAt,
      queueReason: r.queueReason ?? `Kapasitas blok ${pref} penuh`,
    };
  });

  return {
    success: true,
    totalQueued: data.length,
    totalQueuedTeu: data.reduce((s, d) => s + d.teu, 0),
    byBlock,
    data,
  };
});

// Promosikan kontainer dari Daftar Antrean Overflow saat kapasitas blok tersedia kembali
app.post('/api/yard/queue/dispatch', async (request) => {
  const { blockId, limit } = z
    .object({
      blockId: z.string().optional(),
      limit: z.coerce.number().int().min(1).max(500).default(100),
    })
    .parse(request.body ?? {});

  const blockRows = await db.select().from(yardBlocks);
  const physical = await db
    .select({
      blockId: containers.assignedBlockId,
      size: containers.size,
      bay: containers.bay,
      row: containers.row,
      tier: containers.tier,
    })
    .from(containers)
    .where(inArray(containers.status, ['STACKED', 'DISCHARGED']));

  const capMap = new Map(
    blockRows.map((b) => [
      b.id,
      {
        block: b,
        usedTeu: 0,
        occupied: new Set<string>(),
        stackSize: new Map<string, 20 | 40>(),
      },
    ]),
  );

  for (const p of physical) {
    if (!p.blockId || !capMap.has(p.blockId)) continue;
    const entry = capMap.get(p.blockId)!;
    const sz: 20 | 40 = p.size >= 40 ? 40 : 20;
    entry.usedTeu += sz === 40 ? 2 : 1;
    if (p.bay != null && p.row != null && p.tier != null) {
      entry.occupied.add(`${p.bay}:${p.row}:${p.tier}`);
      entry.stackSize.set(`${p.bay}:${p.row}`, sz);
    }
  }

  const queued = await db
    .select()
    .from(containers)
    .where(eq(containers.status, 'QUEUED'))
    .orderBy(asc(containers.queuedAt), asc(containers.arrivalAt), asc(containers.id));

  const candidates = blockId ? queued.filter((q) => q.preferredBlockId === blockId) : queued;

  const findSlot = (
    entry: { block: typeof yardBlocks.$inferSelect; occupied: Set<string>; stackSize: Map<string, 20 | 40> },
    sizeFt: 20 | 40,
  ) => {
    for (let t = 1; t <= entry.block.maxTiers; t++) {
      for (let b = 1; b <= entry.block.maxBays; b++) {
        for (let r = 1; r <= entry.block.maxRows; r++) {
          const stackKey = `${b}:${r}`;
          const lockedSize = entry.stackSize.get(stackKey);
          if (lockedSize !== undefined && lockedSize !== sizeFt) continue;
          const key = `${b}:${r}:${t}`;
          if (!entry.occupied.has(key)) {
            entry.occupied.add(key);
            entry.stackSize.set(stackKey, sizeFt);
            return { bay: b, row: r, tier: t };
          }
        }
      }
    }
    return null;
  };

  const dispatched: Array<{ id: string; containerNumber: string; blockId: string; bay: number; row: number; tier: number }> = [];

  await db.transaction(async (tx) => {
    for (const q of candidates) {
      if (dispatched.length >= limit) break;
      const teu = q.size >= 40 ? 2 : 1;
      const order = [
        ...(q.preferredBlockId && capMap.has(q.preferredBlockId) ? [q.preferredBlockId] : []),
        ...[...capMap.keys()].filter((id) => id !== q.preferredBlockId && !['Z', 'YY'].includes(id)),
      ];
      let chosen: { blockId: string; slot: { bay: number; row: number; tier: number } } | null = null;
      for (const bid of order) {
        const entry = capMap.get(bid)!;
        if (entry.usedTeu + teu > entry.block.capacityTeu) continue;
        const slot = findSlot(entry, q.size >= 40 ? 40 : 20);
        if (slot) {
          entry.usedTeu += teu;
          chosen = { blockId: bid, slot };
          break;
        }
      }
      if (!chosen) continue;

      await tx
        .update(containers)
        .set({
          status: 'STACKED',
          assignedBlockId: chosen.blockId,
          bay: chosen.slot.bay,
          row: chosen.slot.row,
          tier: chosen.slot.tier,
          queuedAt: null,
          queueReason: null,
        })
        .where(eq(containers.id, q.id));

      dispatched.push({
        id: q.id,
        containerNumber: q.containerNumber,
        blockId: chosen.blockId,
        ...chosen.slot,
      });
    }
  });

  const reactive = await runEarlyWarningJob();
  const projected = await runProjectedWarningJob(6);
  const remaining = await db.select({ id: containers.id }).from(containers).where(eq(containers.status, 'QUEUED'));

  return {
    success: true,
    dispatchedCount: dispatched.length,
    remainingQueued: remaining.length,
    dispatched,
    ews: { reactive, projected },
  };
});

// Grid bay x row x tier untuk visualisasi yard 2D & 3D
app.get('/api/yard/slots', async (request) => {
  const { block } = z.object({ block: z.string().optional() }).parse(request.query ?? {});
  const rows = await db.select().from(containers);
  const slots = rows
    .filter((c) => c.status !== 'TRUCK_OUT' && c.status !== 'QUEUED' && c.assignedBlockId && c.bay != null && c.row != null && c.tier != null)
    .filter((c) => !block || c.assignedBlockId === block)
    .map((c) => ({
      containerId: c.id,
      containerNumber: c.containerNumber,
      blockId: c.assignedBlockId,
      bay: c.bay,
      row: c.row,
      tier: c.tier,
      cluster: c.predictedCluster,
      risk: c.riskLevel,
      predictedDwellHours: c.predictedDwellHours,
      status: c.status,
    }));
  return { success: true, total: slots.length, data: slots };
});

// Alert aktif (read-only)
app.get('/api/alerts', async () => {
  const active = await db
    .select()
    .from(earlyWarningAlerts)
    .where(eq(earlyWarningAlerts.isResolved, false))
    .orderBy(desc(earlyWarningAlerts.id))
    .limit(50);
  return { success: true, total: active.length, data: active };
});

app.patch('/api/alerts/:id/resolve', async (request, reply) => {
  const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
  const ok = await resolveAlert(id);
  if (!ok) return reply.status(404).send({ success: false, error: 'Alert tidak ditemukan atau sudah resolved' });
  return { success: true, resolvedId: id };
});

// EWS manual trigger: default mode=both (reaktif + proyektif) agar seluruh lapisan EWS dievaluasi serentak.
app.post('/api/alerts/run-ews', async (request) => {
  const { mode, horizon } = z
    .object({
      mode: z.enum(['reactive', 'projected', 'both']).default('both'),
      horizon: z.coerce.number().int().min(1).max(48).default(6),
    })
    .parse(request.query ?? {});

  const reactive = mode !== 'projected' ? await runEarlyWarningJob() : null;
  const projected = mode !== 'reactive' ? await runProjectedWarningJob(horizon) : null;
  return {
    success: true,
    mode,
    horizonHours: projected?.horizonHours ?? null,
    created: (reactive?.created ?? 0) + (projected?.created ?? 0),
    autoResolved: (reactive?.autoResolved ?? 0) + (projected?.autoResolved ?? 0),
    reactive,
    projected,
  };
});

/** Proyeksi per blok tanpa menulis alert — untuk pratinjau di UI. */
app.get('/api/alerts/projection', async (request) => {
  const { horizon } = z
    .object({ horizon: z.coerce.number().int().min(1).max(48).default(6) })
    .parse(request.query ?? {});
  const data = await projectBlocks(horizon);
  return { success: true, horizonHours: horizon, data };
});

// Riwayat alert (resolved + aktif) untuk halaman Laporan.
app.get('/api/alerts/history', async (request) => {
  const { limit } = z.object({ limit: z.coerce.number().int().min(1).max(1000).default(200) }).parse(request.query ?? {});
  const rows = await db
    .select()
    .from(earlyWarningAlerts)
    .orderBy(desc(earlyWarningAlerts.id))
    .limit(limit);
  return { success: true, total: rows.length, data: rows };
});

export async function seedInitialBlocksIfEmpty() {
  const existing = await db.select().from(yardBlocks);
  if (existing.length > 0) return;
  await db.insert(yardBlocks).values(MENDELEY_CALIBRATED_BLOCKS);
}

const PORT = Number(process.env.PORT) || 4000;
const HOST = process.env.HOST || '127.0.0.1';
const EWS_INTERVAL_MS = Number(process.env.EWS_INTERVAL_MS ?? 120_000);

if (process.argv[1]?.includes('app.ts') || process.argv[1]?.includes('app.js')) {
  try {
    await ensureSchema();
    await seedInitialBlocksIfEmpty();
    await app.listen({ port: PORT, host: HOST });
    app.log.info(`DockSense Core API berjalan pada http://${HOST}:${PORT}`);

    // Job EWS periodik menjalankan evaluasi reaktif + proyektif sekaligus
    if (EWS_INTERVAL_MS > 0) {
      setInterval(async () => {
        try {
          const r = await runEarlyWarningJob();
          const p = await runProjectedWarningJob(6);
          if (r.created || r.autoResolved || p.created || p.autoResolved) {
            app.log.info({ reactive: r, projected: p }, 'EWS job');
          }
        } catch (err) {
          app.log.error(err, 'EWS job gagal');
        }
      }, EWS_INTERVAL_MS).unref();
    }
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}
