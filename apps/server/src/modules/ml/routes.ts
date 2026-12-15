import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { containers, predictionLog, manifestUploads, yardBlocks } from '../../db/schema.js';
import { eq, and, ne, isNull, isNotNull, inArray, sql } from 'drizzle-orm';
import {
  predictBatch,
  predictDwell,
  allocate,
  evaluationSummary,
  comparePredict,
  MLEngineError,
  type DwellInput,
} from '../ml/client.js';
import { evaluateAllBlocks, runEarlyWarningJob } from '../alerts/engine.js';
import { runProjectedWarningJob } from '../alerts/projection.js';
import { applyCapacityPreset, CAPACITY_PRESETS } from '../yard/presets.js';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBeforeAfterPlan, resolveCompanyName, type SimulationOptions } from '../simulation/planner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PRESETS_DIR = path.resolve(__dirname, '../../../data/presets');

const containerInput = z.object({
  id: z.string().min(1),
  containerNumber: z.string().min(1),
  isoCode: z.string().default('20GP'),
  size: z.number().int().refine((v) => v === 20 || v === 40 || v === 45, {
    message: 'Ukuran kontainer harus 20, 40, atau 45 kaki',
  }),
  weightTon: z.number().positive().max(60),
  shippingLine: z.string().optional(),
  destinationPort: z.string().optional(),
  status: z.enum(['PRE_ARRIVAL', 'DISCHARGED', 'STACKED', 'QUEUED', 'TRUCK_OUT']).default('PRE_ARRIVAL'),
  ctrType: z.enum(['DRY', 'RFR', 'TNK', 'O/T', 'OVD', 'FLT']).default('DRY'),
  jobDelDoctype: z.enum(['SPPB', 'BC23', 'LAIN2', 'BCF26', 'PLP', 'LELANG', 'TMBLU', 'NNMITA']).default('SPPB'),
  leadBaplieAtbHours: z.number().min(0).max(240).default(22),
  assignedBlockId: z.string().optional(),
  orderRef: z.string().optional(),
  baplieHour: z.number().int().min(0).max(23).optional(),
  arrivalMonth: z.number().int().min(1).max(12).optional(),
  arrivalDow: z.number().int().min(0).max(6).optional(),
  // Metadata kronologis aman (FIFO & gelombang EWS)
  baplieAt: z.string().nullable().optional(),
  vesselAtbAt: z.string().nullable().optional(),
  dischargedAt: z.string().nullable().optional(),
  stackedAt: z.string().nullable().optional(),
  initialState: z.enum(['IN_YARD', 'ARRIVING', 'WAITING_DISCHARGE']).optional(),
  sourceYardBlock: z.string().nullable().optional(),
  // Validasi pasca-prediksi saja (DIKARANTINA, tidak pernah masuk toMlInput)
  actualDwellHours: z.number().min(0).max(5000).nullable().optional(),
  actualStackDwellHours: z.number().min(-500).max(5000).nullable().optional(),
  actualExitAt: z.string().nullable().optional(),
});

const batchSchema = z.array(containerInput).min(1).max(5000);

const simulationOptionsSchema = z
  .object({
    capacityPreset: z.enum(['safe', 'warning', 'overflow', 'preset_default', 'custom']).optional(),
    bays: z.coerce.number().int().min(2).max(300).optional(),
    rows: z.coerce.number().int().min(2).max(12).optional(),
    tiers: z.coerce.number().int().min(2).max(6).optional(),
    capacityTeu: z.coerce.number().int().min(10).max(20000).optional(),
    includeBaseline: z.boolean().optional(),
    fifoBasis: z.enum(['ts_stack', 'ts_vessel_atb']).optional(),
    warningRatio: z.coerce.number().min(0.4).max(0.95).optional(),
    criticalRatio: z.coerce.number().min(0.5).max(1.0).optional(),
    horizonHours: z.coerce.number().int().min(1).max(48).optional(),
  })
  .optional();

const planCompareRequestSchema = z.union([
  batchSchema.transform((items) => ({ items, options: undefined as SimulationOptions | undefined })),
  z.object({
    items: batchSchema,
    options: simulationOptionsSchema,
  }),
]);

const deployProfileSchema = z
  .object({
    mode: z.enum(['production_calibrated', 'sync_simulation_cap']).default('production_calibrated'),
    scope: z.enum(['SINGLE_ZONE', 'SINGLE_BLOCK', 'TERMINAL_10_BLOCKS']).optional(),
    targetBlockId: z.string().optional(),
    capacityTeu: z.coerce.number().int().min(10).max(20000).optional(),
    resetExistingContainers: z.boolean().optional(),
    skipIdempotency: z.boolean().optional(),
    preserveWaitingWave: z.boolean().optional(),
    preserveIncomingWave: z.boolean().optional(),
  })
  .optional();

const batchRequestSchema = z.union([
  batchSchema.transform((items) => ({ items, deployProfile: undefined })),
  z.object({
    items: batchSchema,
    deployProfile: deployProfileSchema,
  }),
]);

// Ukuran chunk tulis DB: SQLite membatasi jumlah variabel per statement.
const CHUNK = 150;

// Zonasi khusus: selaras dengan allocation.py (allow_hazard / allow_reefer).
const ALLOWED_BLOCKS: Record<string, string[]> = {
  TNK: ['Z', 'YY'],
  FLT: ['Z', 'YY'],
  RFR: ['L', 'M', 'Z', 'YY'],
};

/**
 * Firewall anti-leakage: HANYA 8 fitur pre-arrival + shipping_line yang dikirim ke ML engine.
 * `actualDwellHours` dan `actualExitAt` TIDAK PERNAH diteruskan.
 */
function toMlInput(c: z.infer<typeof containerInput>, now = new Date()): DwellInput {
  return {
    container_id: c.id,
    ctr_size: c.size,
    gross_ton: c.weightTon,
    ctr_type: c.ctrType,
    job_del_doctype: c.jobDelDoctype,
    lead_baplie_atb_h: c.leadBaplieAtbHours,
    baplie_hour: c.baplieHour ?? now.getHours(),
    arrival_month: c.arrivalMonth ?? now.getMonth() + 1,
    arrival_dow: c.arrivalDow ?? (now.getDay() === 0 ? 6 : now.getDay() - 1),
    yard_block: c.assignedBlockId ?? 'UNKNOWN',
    shipping_line: c.shippingLine ?? c.containerNumber.slice(0, 4).toUpperCase(),
  };
}

const compareInput = z.object({
  containerNumber: z.string().min(1).default('SIMU1234567'),
  size: z.number().int().refine((v) => v === 20 || v === 40 || v === 45, {
    message: 'Ukuran kontainer harus 20, 40, atau 45 kaki',
  }),
  weightTon: z.number().positive().max(60),
  ctrType: z.enum(['DRY', 'RFR', 'TNK', 'O/T', 'OVD', 'FLT']).default('DRY'),
  jobDelDoctype: z.enum(['SPPB', 'BC23', 'LAIN2', 'BCF26', 'PLP', 'LELANG', 'TMBLU', 'NNMITA']).default('SPPB'),
  leadBaplieAtbHours: z.number().min(0).max(240).default(22),
  shippingLine: z.string().min(1).default('MSKU'),
  baplieHour: z.number().int().min(0).max(23).default(9),
  arrivalMonth: z.number().int().min(1).max(12).default(9),
  arrivalDow: z.number().int().min(0).max(6).default(1),
});

export async function mlRoutes(app: FastifyInstance) {
  app.get('/api/ml/health', async (_req, reply) => {
    try {
      const info = await predictHealth();
      return { success: true, data: info };
    } catch (err) {
      return reply.status(503).send({ success: false, error: (err as Error).message });
    }
  });

  app.get('/api/ml/model-info', async (_req, reply) => {
    try {
      const { modelInfo } = await import('../ml/client.js');
      return { success: true, data: await modelInfo() };
    } catch (err) {
      return reply.status(503).send({ success: false, error: (err as Error).message });
    }
  });

  app.get('/api/ml/evaluation', async (_req, reply) => {
    try {
      return { success: true, data: await evaluationSummary() };
    } catch (err) {
      return reply.status(503).send({ success: false, error: (err as Error).message });
    }
  });

  app.post('/api/ml/compare', async (request, reply) => {
    const data = compareInput.parse(request.body ?? {});
    try {
      const res = await comparePredict({
        container_id: data.containerNumber,
        ctr_size: data.size,
        gross_ton: data.weightTon,
        ctr_type: data.ctrType,
        job_del_doctype: data.jobDelDoctype,
        lead_baplie_atb_h: data.leadBaplieAtbHours,
        shipping_line: data.shippingLine,
        baplie_hour: data.baplieHour,
        arrival_month: data.arrivalMonth,
        arrival_dow: data.arrivalDow,
        yard_block: 'UNKNOWN',
      });
      return { success: true, data: res };
    } catch (err) {
      if (err instanceof MLEngineError) {
        return reply.status(err.status === 503 ? 503 : 502).send({ success: false, error: err.message });
      }
      throw err;
    }
  });

  /**
   * Ingest manifest BAPLIE ke Yard Produksi:
   * - Memperbaiki bug double-counting TEU & tabrakan slot fisik DB
   * - Menyimpan kontainer overflow sebagai status='QUEUED' (Daftar Antrean Overflow persisten)
   * - Menjalankan EWS reaktif & proyektif secara sinkron setelah commit
   */
  app.post('/api/containers/batch', async (request, reply) => {
    const parsed = batchRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        success: false,
        error: 'Format data manifest tidak valid',
        details: parsed.error.format(),
      });
    }
    const { items, deployProfile } = parsed.data;

    const isTerminal10 =
      deployProfile?.scope === 'TERMINAL_10_BLOCKS' ||
      (!deployProfile?.targetBlockId && (deployProfile?.capacityTeu ?? 0) >= 1500);

    // Opsional: sinkronkan kapasitas demo agar simulasi over-capacity 1:1 memicu EWS & Queue di DB
    if (deployProfile?.mode === 'sync_simulation_cap') {
      if (isTerminal10) {
        const basePreset = await applyCapacityPreset('mendeley_calibrated');
        if (deployProfile.capacityTeu && deployProfile.capacityTeu !== basePreset.totalCapacityTeu) {
          const ratio = deployProfile.capacityTeu / basePreset.totalCapacityTeu;
          await db.transaction(async (tx) => {
            for (const b of CAPACITY_PRESETS.mendeley_calibrated.blocks) {
              const cap = Math.max(24, Math.round(b.capacityTeu * ratio));
              const nextBays = Math.max(2, Math.ceil(cap / Math.max(1, b.maxRows * b.maxTiers)));
              await tx.update(yardBlocks).set({ capacityTeu: cap, maxBays: nextBays }).where(eq(yardBlocks.id, b.id));
            }
          });
        }
      } else if (deployProfile.targetBlockId && deployProfile.capacityTeu) {
        const [blk] = await db.select().from(yardBlocks).where(eq(yardBlocks.id, deployProfile.targetBlockId));
        if (blk) {
          const nextBays = Math.max(2, Math.ceil(deployProfile.capacityTeu / Math.max(1, blk.maxRows * blk.maxTiers)));
          await db
            .update(yardBlocks)
            .set({ capacityTeu: deployProfile.capacityTeu, maxBays: nextBays })
            .where(eq(yardBlocks.id, deployProfile.targetBlockId));
        }
      } else {
        await applyCapacityPreset('demo_tight');
        if (deployProfile.capacityTeu) {
          // Distribusikan kapasitas simulasi proporsional ke blok DRY utama I, L, P agar total cocok persis
          const mainDry = ['I', 'L', 'P'];
          const totalShare = deployProfile.capacityTeu;
          const perBlock = Math.max(16, Math.floor(totalShare / mainDry.length));
          const remainder = Math.max(0, totalShare - perBlock * mainDry.length);
          const allBlks = await db.select().from(yardBlocks);
          await db.transaction(async (tx) => {
            for (const b of allBlks) {
              const idx = mainDry.indexOf(b.id);
              const cap = idx >= 0 ? perBlock + (idx === 0 ? remainder : 0) : b.capacityTeu;
              const nextBays = Math.max(2, Math.ceil(cap / Math.max(1, b.maxRows * b.maxTiers)));
              if (idx >= 0) {
                await tx.update(yardBlocks).set({ capacityTeu: cap, maxBays: nextBays }).where(eq(yardBlocks.id, b.id));
              }
            }
          });
        }
      }
      if (deployProfile.resetExistingContainers) {
        await db.delete(containers);
        await db.delete(manifestUploads);
      }
    }

    const blockRows = await db.select().from(yardBlocks);
    const realBlockIds = blockRows.map((b) => b.id);
    if (realBlockIds.length === 0) {
      return reply.status(503).send({ success: false, error: 'Master blok yard kosong; jalankan seeding dulu' });
    }
    const asRealBlock = (b?: string | null) => (b && realBlockIds.includes(b) ? b : undefined);

    const manifestKey = createHash('sha256')
      .update(JSON.stringify(items.map((i) => i.id).sort()))
      .digest('hex');

    if (!deployProfile?.skipIdempotency) {
      const seen = await db
        .select({ id: manifestUploads.id })
        .from(manifestUploads)
        .where(eq(manifestUploads.manifestKey, manifestKey));
      if (seen.length > 0) {
        return reply.status(200).send({
          success: true,
          idempotent: true,
          inserted: 0,
          message: 'Manifest ini sudah pernah diproses',
        });
      }
    }

    let predictions;
    try {
      predictions = await predictBatch(items.map((i) => toMlInput(i)));
    } catch (err) {
      if (err instanceof MLEngineError) {
        return reply.status(502).send({
          success: false,
          error: 'ML engine tidak tersedia, manifest tidak disimpan',
          detail: err.message,
        });
      }
      throw err;
    }

    const byId = new Map(predictions.data.map((p) => [p.container_id, p]));
    const incomingIds = new Set(items.map((i) => i.id));
    const now = new Date().toISOString();

    // Hitung okupansi & slot terisi EKSISTING (HANYA kontainer fisik STACKED/DISCHARGED di luar batch baru -> bebas double-count!)
    const existingActive = await db
      .select({
        id: containers.id,
        block: containers.assignedBlockId,
        size: containers.size,
        status: containers.status,
        bay: containers.bay,
        row: containers.row,
        tier: containers.tier,
      })
      .from(containers)
      .where(inArray(containers.status, ['STACKED', 'DISCHARGED']));

    const capState = new Map(
      blockRows.map((b) => [
        b.id,
        {
          spec: b,
          cap: b.capacityTeu,
          used: 0,
          occupied: new Set<string>(),
          stackSize: new Map<string, 20 | 40>(), // ISO 668: kunci ukuran (20ft/40ft) per (bay:row)
        },
      ]),
    );

    for (const c of existingActive) {
      if (incomingIds.has(c.id)) continue;
      if (!c.block || !capState.has(c.block)) continue;
      const st = capState.get(c.block)!;
      const sz: 20 | 40 = c.size >= 40 ? 40 : 20;
      st.used += sz === 40 ? 2 : 1;
      if (c.bay != null && c.row != null && c.tier != null) {
        st.occupied.add(`${c.bay}:${c.row}:${c.tier}`);
        st.stackSize.set(`${c.bay}:${c.row}`, sz);
      }
    }

    const allocatePhysicalSlot = (blockId: string, sizeFt: 20 | 40): { bay: number; row: number; tier: number } | null => {
      const st = capState.get(blockId);
      if (!st) return null;
      for (let t = 1; t <= st.spec.maxTiers; t++) {
        for (let b = 1; b <= st.spec.maxBays; b++) {
          for (let r = 1; r <= st.spec.maxRows; r++) {
            const stackKey = `${b}:${r}`;
            const lockedSize = st.stackSize.get(stackKey);
            // Standar keselamatan ISO 668: dilarang menumpuk 40ft di atas 20ft maupun sebaliknya
            if (lockedSize !== undefined && lockedSize !== sizeFt) continue;
            const key = `${b}:${r}:${t}`;
            if (!st.occupied.has(key)) {
              st.occupied.add(key);
              st.stackSize.set(stackKey, sizeFt);
              return { bay: b, row: r, tier: t };
            }
          }
        }
      }
      return null;
    };

    // Urutkan kronologis (IN_YARD lebih dulu, lalu timestamp kedatangan) agar overflow mengikuti antrean FIFO yang adil
    const sortedItems = [...items].sort((a, b) => {
      const rank = (x: typeof a) => (x.initialState === 'IN_YARD' ? 0 : x.initialState === 'ARRIVING' ? 1 : 2);
      const rDiff = rank(a) - rank(b);
      if (rDiff !== 0) return rDiff;
      const ta = a.stackedAt ?? a.vesselAtbAt ?? a.baplieAt ?? '';
      const tb = b.stackedAt ?? b.vesselAtbAt ?? b.baplieAt ?? '';
      return ta.localeCompare(tb);
    });

    interface ResolvedRow {
      c: z.infer<typeof containerInput>;
      p: (typeof predictions.data)[number] | undefined;
      finalStatus: 'STACKED' | 'PRE_ARRIVAL' | 'QUEUED';
      assignedBlockId: string | null;
      preferredBlockId: string;
      bay: number | null;
      row: number | null;
      tier: number | null;
      queuedAt: string | null;
      queueReason: string | null;
    }

    const resolvedRows: ResolvedRow[] = [];
    const rejected: Array<{ id: string; containerNumber: string; want: string; reason: string; teu: number }> = [];

    const restrictedBlocks =
      deployProfile?.mode === 'sync_simulation_cap' && deployProfile.targetBlockId
        ? [deployProfile.targetBlockId]
        : deployProfile?.mode === 'sync_simulation_cap' && deployProfile.capacityTeu && !isTerminal10
          ? ['I', 'L', 'P']
          : null;

    for (const c of sortedItems) {
      const p = byId.get(c.id);
      const teu = c.size >= 40 ? 2 : 1;
      const allowedByType = ALLOWED_BLOCKS[c.ctrType];
      const isAllowed = (b: string) => {
        if (!capState.has(b)) return false;
        if (restrictedBlocks && !restrictedBlocks.includes(b)) return false;
        if (c.sourceYardBlock && b === c.sourceYardBlock) return true;
        return allowedByType ? allowedByType.includes(b) : !['Z', 'YY'].includes(b);
      };

      const zoneDefault =
        (p?.kproto_zone ?? p?.cluster_label) === 'FAST'
          ? 'I'
          : (p?.kproto_zone ?? p?.cluster_label) === 'SLOW'
            ? 'P'
            : 'L';

      const wanted = [
        asRealBlock(deployProfile?.targetBlockId),
        asRealBlock(c.assignedBlockId),
        asRealBlock(c.sourceYardBlock),
        asRealBlock(p?.recommended_block),
        asRealBlock(zoneDefault),
      ].filter((b): b is string => b != null && isAllowed(b));

      const allowedBlocks = [...capState.keys()].filter(isAllowed);
      const plan = [...new Set([...wanted, ...allowedBlocks])];
      const preferredBlockId = plan[0] ?? realBlockIds[0];

      // Gelombang pra-kedatangan (WAITING_DISCHARGE atau seluruh gelombang baru) dapat dipertahankan sebagai PRE_ARRIVAL
      // agar proyeksi EWS +H jam mendeteksi lonjakan sebelum blok menyentuh 75%
      const keepAsIncomingWave =
        (deployProfile?.preserveIncomingWave && c.initialState !== 'IN_YARD') ||
        (deployProfile?.preserveWaitingWave && c.initialState === 'WAITING_DISCHARGE');
      if (keepAsIncomingWave) {
        resolvedRows.push({
          c,
          p,
          finalStatus: 'PRE_ARRIVAL',
          assignedBlockId: null,
          preferredBlockId,
          bay: null,
          row: null,
          tier: null,
          queuedAt: null,
          queueReason: null,
        });
        continue;
      }

      let chosenBlock: string | null = null;
      let chosenSlot: { bay: number; row: number; tier: number } | null = null;
      let lastReason = '';

      for (const b of plan) {
        const st = capState.get(b)!;
        if (st.used + teu > st.cap) {
          lastReason = `Blok ${b} penuh (${st.used}/${st.cap} TEU)`;
          continue;
        }
        const slot = allocatePhysicalSlot(b, c.size >= 40 ? 40 : 20);
        if (!slot) {
          lastReason = `Slot homogen ${c.size >= 40 ? '40ft' : '20ft'} blok ${b} penuh (standar ISO 668)`;
          continue;
        }
        st.used += teu;
        chosenBlock = b;
        chosenSlot = slot;
        break;
      }

      if (chosenBlock && chosenSlot) {
        resolvedRows.push({
          c,
          p,
          finalStatus: 'STACKED',
          assignedBlockId: chosenBlock,
          preferredBlockId,
          bay: chosenSlot.bay,
          row: chosenSlot.row,
          tier: chosenSlot.tier,
          queuedAt: null,
          queueReason: null,
        });
      } else {
        const reason =
          plan.length > 0
            ? lastReason || `Semua blok yang diizinkan penuh (${plan.join(', ')})`
            : `Tidak ada blok yang mengizinkan tipe ${c.ctrType}`;
        rejected.push({ id: c.id, containerNumber: c.containerNumber, want: preferredBlockId, reason, teu });
        resolvedRows.push({
          c,
          p,
          finalStatus: 'QUEUED',
          assignedBlockId: null,
          preferredBlockId,
          bay: null,
          row: null,
          tier: null,
          queuedAt: now,
          queueReason: reason,
        });
      }
    }

    // Simpan ke DB dalam satu transaksi konsisten
    await db.transaction(async (tx) => {
      await tx
        .insert(manifestUploads)
        .values({
          manifestKey,
          containerCount: items.length,
          source: deployProfile?.mode === 'sync_simulation_cap' ? 'SIMULATION_DEPLOY' : 'BAPLIE',
        })
        .onConflictDoNothing();

      for (let i = 0; i < resolvedRows.length; i += CHUNK) {
        const slice = resolvedRows.slice(i, i + CHUNK);
        await tx
          .insert(containers)
          .values(
            slice.map(({ c, p, finalStatus, assignedBlockId, preferredBlockId, bay, row, tier, queuedAt, queueReason }) => ({
              id: c.id,
              containerNumber: c.containerNumber,
              isoCode: c.isoCode,
              size: c.size === 45 ? 40 : c.size,
              weightTon: c.weightTon,
              shippingLine: c.shippingLine ?? c.containerNumber.slice(0, 4).toUpperCase(),
              destinationPort: c.destinationPort ?? 'IDJKT',
              status: finalStatus,
              arrivalAt: c.stackedAt ?? c.vesselAtbAt ?? c.baplieAt ?? now,
              dischargedAt: c.dischargedAt ?? null,
              preferredBlockId,
              queuedAt,
              queueReason,
              predictedDwellHours: p?.predicted_dwell_hours,
              predictedP25Hours: p?.quantiles.q25,
              predictedP75Hours: p?.quantiles.q75,
              predictedP90Hours: p?.quantiles.q90,
              ciLowHours: p?.interval.low_hours,
              ciHighHours: p?.interval.high_hours,
              predictedCluster: p?.cluster_label,
              riskLevel: p?.risk,
              modelVariant: p?.variant,
              recommendedCluster: p?.cluster_id,
              xgbPredictedDwellHours: p?.xgb_predicted_dwell_hours ?? null,
              kprotoCluster: p?.kproto_cluster_id ?? null,
              kprotoZone: p?.kproto_zone ?? null,
              assignedBlockId,
              bay,
              row,
              tier,
              ctrType: c.ctrType,
              jobDelDoctype: c.jobDelDoctype,
              leadBaplieAtbHours: c.leadBaplieAtbHours,
              createdAt: now,
            })),
          )
          .onConflictDoUpdate({
            target: containers.id,
            set: {
              status: sql`excluded.status`,
              arrivalAt: sql`excluded.arrival_at`,
              preferredBlockId: sql`excluded.preferred_block_id`,
              queuedAt: sql`excluded.queued_at`,
              queueReason: sql`excluded.queue_reason`,
              predictedDwellHours: sql`excluded.predicted_dwell_hours`,
              predictedP25Hours: sql`excluded.predicted_p25_hours`,
              predictedP75Hours: sql`excluded.predicted_p75_hours`,
              predictedP90Hours: sql`excluded.predicted_p90_hours`,
              predictedCluster: sql`excluded.predicted_cluster`,
              riskLevel: sql`excluded.risk_level`,
              ciLowHours: sql`excluded.ci_low_hours`,
              ciHighHours: sql`excluded.ci_high_hours`,
              xgbPredictedDwellHours: sql`excluded.xgb_predicted_dwell_hours`,
              kprotoCluster: sql`excluded.kproto_cluster`,
              kprotoZone: sql`excluded.kproto_zone`,
              assignedBlockId: sql`excluded.assigned_block_id`,
              bay: sql`excluded.bay`,
              row: sql`excluded.row`,
              tier: sql`excluded.tier`,
              ctrType: sql`excluded.ctr_type`,
              jobDelDoctype: sql`excluded.job_del_doctype`,
              leadBaplieAtbHours: sql`excluded.lead_baplie_atb_hours`,
            },
          });
      }

      for (let i = 0; i < predictions.data.length; i += CHUNK) {
        await tx.insert(predictionLog).values(
          predictions.data.slice(i, i + CHUNK).map((p) => ({
            containerId: p.container_id,
            variant: p.variant,
            modelVersion: p.model_version,
            p25Hours: p.quantiles.q25,
            medianHours: p.predicted_dwell_hours,
            p75Hours: p.quantiles.q75,
            p90Hours: p.quantiles.q90,
            ciLowHours: p.interval.low_hours,
            ciHighHours: p.interval.high_hours,
            clusterLabel: p.cluster_label,
            recommendedBlock: p.recommended_block,
          })),
        );
      }
    });

    // Jalankan EWS reaktif & proyektif SECARA SINKRON agar alert langsung aktif saat ingest selesai
    const ewsReactive = await runEarlyWarningJob();
    const ewsProjected = await runProjectedWarningJob(6);
    const blockEvaluations = await evaluateAllBlocks();

    const stackedCount = resolvedRows.filter((r) => r.finalStatus === 'STACKED').length;
    const queuedCount = resolvedRows.filter((r) => r.finalStatus === 'QUEUED').length;
    const preArrivalWaveCount = resolvedRows.filter((r) => r.finalStatus === 'PRE_ARRIVAL').length;

    return reply.status(201).send({
      success: true,
      inserted: items.length,
      stacked: stackedCount,
      queued: queuedCount,
      preArrivalWave: preArrivalWaveCount,
      slotted: stackedCount,
      unassigned: queuedCount,
      mlLatencyMs: predictions.latency_ms,
      affectedBlocks: [...new Set(resolvedRows.map((r) => r.assignedBlockId ?? r.preferredBlockId).filter(Boolean))],
      blockEvaluations,
      ews: { reactive: ewsReactive, projected: ewsProjected },
      rejected: rejected.slice(0, 50),
      allocationNote:
        queuedCount > 0
          ? `${queuedCount} kontainer melebihi kapasitas dan disimpan ke Daftar Antrean Overflow (QUEUED).`
          : null,
    });
  });

  app.post('/api/containers/allocate', async (request, reply) => {
    const parsed = batchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ success: false, error: 'Format tidak valid', details: parsed.error.format() });
    }
    try {
      const result = await allocate(parsed.data.map((i) => toMlInput(i)));
      return { success: true, ...result };
    } catch (err) {
      if (err instanceof MLEngineError) {
        return reply.status(err.status === 503 ? 503 : 502).send({ success: false, error: err.message });
      }
      throw err;
    }
  });

  app.get('/api/containers', async (request) => {
    const q = z
      .object({
        block: z.string().optional(),
        cluster: z.enum(['FAST', 'MEDIUM', 'SLOW']).optional(),
        kprotoCluster: z.coerce.number().int().min(0).max(5).optional(),
        shippingLine: z.string().optional(),
        search: z.string().optional(),
        status: z.enum(['PRE_ARRIVAL', 'DISCHARGED', 'STACKED', 'QUEUED', 'TRUCK_OUT']).optional(),
        unassigned: z
          .enum(['true', 'false'])
          .optional()
          .transform((v) => (v === undefined ? undefined : v === 'true')),
        offset: z.coerce.number().int().min(0).default(0),
        limit: z.coerce.number().min(1).max(500).default(100),
      })
      .parse(request.query ?? {});

    const cleanSearch = q.search?.trim().toUpperCase();
    const cleanLine = q.shippingLine?.trim().toUpperCase();

    const where = [
      q.block ? eq(containers.assignedBlockId, q.block) : undefined,
      q.cluster ? eq(containers.predictedCluster, q.cluster) : undefined,
      q.kprotoCluster != null ? eq(containers.kprotoCluster, q.kprotoCluster) : undefined,
      q.status ? eq(containers.status, q.status) : ne(containers.status, 'TRUCK_OUT'),
      cleanLine
        ? sql`upper(coalesce(${containers.shippingLine}, substr(${containers.containerNumber}, 1, 4))) = ${cleanLine}`
        : undefined,
      cleanSearch
        ? sql`(upper(${containers.containerNumber}) LIKE ${`%${cleanSearch}%`} OR upper(${containers.id}) LIKE ${`%${cleanSearch}%`} OR upper(coalesce(${containers.shippingLine}, '')) LIKE ${`%${cleanSearch}%`})`
        : undefined,
      q.unassigned === true
        ? isNull(containers.assignedBlockId)
        : q.unassigned === false
          ? isNotNull(containers.assignedBlockId)
          : undefined,
    ].filter((c): c is NonNullable<typeof c> => c !== undefined);
    const filter = and(...where);

    const [{ total }] = await db.select({ total: sql<number>`count(*)` }).from(containers).where(filter);
    const rows = await db.select().from(containers).where(filter).limit(q.limit).offset(q.offset);

    const data = rows.map((r) => ({ ...r, origin: r.id.startsWith('MNF-') ? 'SIMULASI' : 'BAPLIE' }));
    return { success: true, total, count: data.length, offset: q.offset, data };
  });

  /** Daftar perusahaan pelayaran / customer aktif di yard untuk pelacakan per pesanan perusahaan. */
  app.get('/api/containers/shipping-lines', async () => {
    const rows = await db
      .select({
        id: containers.id,
        containerNumber: containers.containerNumber,
        shippingLine: containers.shippingLine,
        size: containers.size,
        status: containers.status,
        assignedBlockId: containers.assignedBlockId,
        predictedCluster: containers.predictedCluster,
        kprotoZone: containers.kprotoZone,
        predictedDwellHours: containers.predictedDwellHours,
      })
      .from(containers)
      .where(ne(containers.status, 'TRUCK_OUT'));

    const map = new Map<
      string,
      {
        shippingLine: string;
        companyName: string;
        count: number;
        queuedCount: number;
        teu: number;
        blocks: Set<string>;
        zones: { FAST: number; MEDIUM: number; SLOW: number };
        dwellSum: number;
        dwellCount: number;
      }
    >();

    for (const r of rows) {
      const code = (r.shippingLine ?? r.containerNumber.slice(0, 4)).trim().toUpperCase().slice(0, 4) || 'UMUM';
      let entry = map.get(code);
      if (!entry) {
        entry = {
          shippingLine: code,
          companyName: resolveCompanyName(code),
          count: 0,
          queuedCount: 0,
          teu: 0,
          blocks: new Set<string>(),
          zones: { FAST: 0, MEDIUM: 0, SLOW: 0 },
          dwellSum: 0,
          dwellCount: 0,
        };
        map.set(code, entry);
      }
      entry.count++;
      if (r.status === 'QUEUED') entry.queuedCount++;
      entry.teu += r.size >= 40 ? 2 : 1;
      if (r.assignedBlockId) entry.blocks.add(r.assignedBlockId);
      const zZone = r.kprotoZone ?? r.predictedCluster;
      if (zZone === 'FAST' || zZone === 'MEDIUM' || zZone === 'SLOW') entry.zones[zZone]++;
      if (r.predictedDwellHours != null) {
        entry.dwellSum += r.predictedDwellHours;
        entry.dwellCount++;
      }
    }

    const data = [...map.values()]
      .map((e) => ({
        shippingLine: e.shippingLine,
        companyName: e.companyName,
        count: e.count,
        queuedCount: e.queuedCount,
        teu: e.teu,
        blocks: [...e.blocks].sort(),
        zones: e.zones,
        avgDwellHours: e.dwellCount > 0 ? Number((e.dwellSum / e.dwellCount).toFixed(1)) : null,
      }))
      .sort((a, b) => b.count - a.count);

    return { success: true, total: data.length, data };
  });

  /** Katalog 5 preset nyata dari dataset Mendeley (50 s.d. 3.477 kontainer / 1-2 hari). */
  app.get('/api/simulation/presets', async (_request, reply) => {
    try {
      const raw = await readFile(path.join(PRESETS_DIR, 'index.json'), 'utf-8');
      const presets = JSON.parse(raw);
      return { success: true, total: presets.length, data: presets };
    } catch {
      return reply.status(404).send({ success: false, error: 'Katalog preset dataset tidak ditemukan' });
    }
  });

  app.get('/api/simulation/presets/:id', async (request, reply) => {
    const { id } = z
      .object({ id: z.string().regex(/^[a-z0-9_]+$/, 'ID preset tidak valid') })
      .parse(request.params);
    try {
      const catalogRaw = await readFile(path.join(PRESETS_DIR, 'index.json'), 'utf-8');
      const catalog = JSON.parse(catalogRaw) as Array<Record<string, unknown>>;
      const meta = catalog.find((p) => p.id === id);
      if (!meta) return reply.status(404).send({ success: false, error: `Preset ${id} tidak ditemukan` });
      const itemsRaw = await readFile(path.join(PRESETS_DIR, `${id}.json`), 'utf-8');
      const items = JSON.parse(itemsRaw);
      return { success: true, preset: meta, count: items.length, data: items };
    } catch {
      return reply.status(404).send({ success: false, error: `Berkas preset ${id} gagal dibaca` });
    }
  });

  /** Contoh manifes nyata 50 kontainer (diperkaya timestamp nyata ts_baplie/ts_vessel_atb/ts_stack). */
  app.get('/api/simulation/sample-manifest', async (_request, reply) => {
    const candidates = [
      path.join(PRESETS_DIR, 'quick_50.json'),
      path.resolve(__dirname, '../../../data/sample_manifest_50.json'),
      path.resolve(__dirname, '../../../../../manifest_baplie_50_kontainer.json'),
    ];
    for (const p of candidates) {
      try {
        const raw = await readFile(p, 'utf-8');
        const items = JSON.parse(raw);
        if (Array.isArray(items) && items.length > 0) {
          return { success: true, source: 'Mendeley Event Log (2021-09-09)', count: items.length, data: items };
        }
      } catch {
        // coba kandidat berikutnya
      }
    }
    return reply.status(404).send({ success: false, error: 'Berkas sampel manifes 50 kontainer tidak ditemukan' });
  });

  /**
   * Simulasi perbandingan 3-arah SEBELUM (Manual FIFO berbasis timestamp nyata)
   * vs XGBoost vs LightGBM + K-Prototypes pada kapasitas terkunci & EWS + Antrean Overflow.
   */
  app.post('/api/simulation/plan-compare', async (request, reply) => {
    const parsed = planCompareRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        success: false,
        error: 'Format data manifes atau opsi simulasi tidak valid',
        details: parsed.error.format(),
      });
    }
    const { items, options } = parsed.data;
    let predictions;
    try {
      predictions = await predictBatch(items.map((i) => toMlInput(i)));
    } catch (err) {
      if (err instanceof MLEngineError) {
        return reply.status(502).send({
          success: false,
          error: 'ML engine tidak tersedia untuk simulasi perbandingan',
          detail: err.message,
        });
      }
      throw err;
    }

    const comparison = buildBeforeAfterPlan(items, predictions.data, options);
    return {
      success: true,
      mlLatencyMs: predictions.latency_ms,
      data: comparison,
    };
  });

  /** Satu kontainer — dipakai UI untuk detail yang tidak ada di halaman tabel aktif. */
  app.get('/api/containers/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const [row] = await db.select().from(containers).where(eq(containers.id, id)).limit(1);
    if (!row) return reply.status(404).send({ success: false, error: 'Kontainer tidak ditemukan' });
    return { success: true, data: { ...row, origin: row.id.startsWith('MNF-') ? 'SIMULASI' : 'BAPLIE' } };
  });

  app.get('/api/containers/summary', async () => {
    const active = ne(containers.status, 'TRUCK_OUT');
    const [counted] = await db.select({ count: sql<number>`count(*)` }).from(containers).where(active);
    const [queuedCounted] = await db
      .select({ count: sql<number>`count(*)` })
      .from(containers)
      .where(eq(containers.status, 'QUEUED'));
    const byCluster = await db
      .select({ cluster: containers.predictedCluster, n: sql<number>`count(*)` })
      .from(containers)
      .where(active)
      .groupBy(containers.predictedCluster);
    const byKproto = await db
      .select({ kproto: containers.kprotoCluster, n: sql<number>`count(*)` })
      .from(containers)
      .where(active)
      .groupBy(containers.kprotoCluster);
    const clusters = { FAST: 0, MEDIUM: 0, SLOW: 0, tanpaLabel: 0 };
    for (const r of byCluster) {
      if (r.cluster === 'FAST' || r.cluster === 'MEDIUM' || r.cluster === 'SLOW') clusters[r.cluster] = r.n;
      else clusters.tanpaLabel += r.n;
    }
    const kprotoClusters: Record<string, number> = { '0': 0, '1': 0, '2': 0, belumDipetakan: 0 };
    for (const r of byKproto) {
      if (r.kproto === 0 || r.kproto === 1 || r.kproto === 2) kprotoClusters[String(r.kproto)] = r.n;
      else kprotoClusters.belumDipetakan += r.n;
    }
    return { success: true, data: { total: counted.count, queued: queuedCounted.count, clusters, kprotoClusters } };
  });

  /**
   * Penugasan ulang blok (termasuk promosi manual dari QUEUED ke blok tertentu).
   * Menjalankan EWS reaktif & proyektif secara sinkron setelah selesai.
   */
  app.post('/api/containers/reassign', async (request, reply) => {
    const parsed = z
      .object({
        ids: z.array(z.string().min(1)).min(1).max(5000),
        blockId: z.string().min(1),
      })
      .safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ success: false, error: 'Permintaan tidak valid', details: parsed.error.format() });
    }
    const { ids, blockId } = parsed.data;

    const [block] = await db.select().from(yardBlocks).where(eq(yardBlocks.id, blockId));
    if (!block) return reply.status(404).send({ success: false, error: `Blok ${blockId} tidak ada` });

    const rows = await db
      .select()
      .from(containers)
      .where(and(inArray(containers.id, ids.slice(0, 500)), ne(containers.status, 'TRUCK_OUT')));
    for (let i = 500; i < ids.length; i += 500) {
      rows.push(
        ...(await db
          .select()
          .from(containers)
          .where(and(inArray(containers.id, ids.slice(i, i + 500)), ne(containers.status, 'TRUCK_OUT')))),
      );
    }
    if (rows.length === 0) return reply.status(404).send({ success: false, error: 'Tidak ada kontainer aktif dari ids tersebut' });

    const used = (
      await db
        .select({ size: containers.size })
        .from(containers)
        .where(and(eq(containers.assignedBlockId, blockId), inArray(containers.status, ['STACKED', 'DISCHARGED'])))
    ).reduce((s, c) => s + (c.size >= 40 ? 2 : 1), 0);
    const need = rows
      .filter((r) => r.assignedBlockId !== blockId || r.status === 'QUEUED')
      .reduce((s, r) => s + (r.size >= 40 ? 2 : 1), 0);

    if (used + need > block.capacityTeu) {
      return reply.status(409).send({
        success: false,
        error: `Kapasitas blok ${blockId} tidak cukup: ${used}+${need} > ${block.capacityTeu} TEU`,
        used,
        need,
        capacity: block.capacityTeu,
      });
    }

    const affected = rows.filter((r) => r.assignedBlockId !== blockId || r.status === 'QUEUED');
    if (affected.length > 0) {
      for (let i = 0; i < affected.length; i += 500) {
        const slice = affected.slice(i, i + 500);
        await db.transaction(async (tx) => {
          for (const r of slice) {
            await tx
              .update(containers)
              .set({
                assignedBlockId: blockId,
                status: 'STACKED',
                bay: null,
                row: null,
                tier: null,
                queuedAt: null,
                queueReason: null,
              })
              .where(eq(containers.id, r.id));
          }
        });
      }
    }

    const ewsReactive = await runEarlyWarningJob();
    const ewsProjected = await runProjectedWarningJob(6);

    return {
      success: true,
      moved: affected.length,
      unchanged: rows.length - affected.length,
      blockId,
      usedAfter: used + need,
      ews: { reactive: ewsReactive, projected: ewsProjected },
    };
  });

  app.post('/predict/dwell-time', async (request, reply) => {
    const parsed = containerInput.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ success: false, error: 'Input tidak valid', details: parsed.error.format() });
    }
    try {
      const p = await predictDwell(toMlInput(parsed.data));
      return { success: true, data: p };
    } catch (err) {
      return reply.status(502).send({ success: false, error: (err as Error).message });
    }
  });
}

async function predictHealth() {
  const { health } = await import('../ml/client.js');
  return health();
}
