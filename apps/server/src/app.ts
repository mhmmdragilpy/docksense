import Fastify from 'fastify';
import cors from '@fastify/cors';
import { db, ensureSchema } from './db/index.js';
import { yardBlocks, containers, earlyWarningAlerts } from './db/schema.js';
import {
  evaluateAllBlocks,
  runEarlyWarningJob,
  resolveAlert,
} from './modules/alerts/engine.js';
import { mlRoutes } from './modules/ml/routes.js';
import { eq, desc } from 'drizzle-orm';
import { z } from 'zod';

export const app = Fastify({
  logger: { level: process.env.LOG_LEVEL ?? 'info' },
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
app.get('/api/yard/blocks', async () => ({
  success: true,
  data: await evaluateAllBlocks(),
}));

// Grid bay x row x tier untuk visualisasi yard 2D
app.get('/api/yard/slots', async (request) => {
  const { block } = z.object({ block: z.string().optional() }).parse(request.query ?? {});
  const rows = await db.select().from(containers);
  const slots = rows
    .filter((c) => c.assignedBlockId && c.bay != null && c.row != null && c.tier != null)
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

// Alert aktif (tidak lagi memicu alert baru)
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

// EWS manual trigger (untuk demo). Di produksi dijalankan scheduler.
app.post('/api/alerts/run-ews', async () => {
  const result = await runEarlyWarningJob();
  return { success: true, ...result };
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

  // Selaras dengan services/ml-engine/allocation.py (DEFAULT_BLOCKS)
  await db.insert(yardBlocks).values([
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
  ]);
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

    // Job EWS terpisah dari request handler
    if (EWS_INTERVAL_MS > 0) {
      setInterval(async () => {
        try {
          const r = await runEarlyWarningJob();
          if (r.created || r.autoResolved) {
            app.log.info({ ...r }, 'EWS job');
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
