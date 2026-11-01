import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { containers, predictionLog, manifestUploads, yardBlocks } from '../../db/schema.js';
import { eq, and, ne, isNull, isNotNull, inArray, sql } from 'drizzle-orm';
import { predictBatch, predictDwell, allocate, MLEngineError, type DwellInput } from '../ml/client.js';
import { evaluateBlockOccupancy } from '../alerts/engine.js';
import { createHash } from 'node:crypto';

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
  status: z.enum(['PRE_ARRIVAL', 'DISCHARGED', 'STACKED', 'TRUCK_OUT']).default('PRE_ARRIVAL'),
  ctrType: z.enum(['DRY', 'RFR', 'TNK', 'O/T', 'OVD', 'FLT']).default('DRY'),
  jobDelDoctype: z.enum(['SPPB', 'BC23', 'LAIN2', 'BCF26', 'PLP', 'LELANG', 'TMBLU', 'NNMITA']).default('SPPB'),
  leadBaplieAtbHours: z.number().min(0).max(240).default(22),
  assignedBlockId: z.string().optional(),
});

const batchSchema = z.array(containerInput).min(1).max(5000);

// Ukuran chunk tulis DB: SQLite membatasi jumlah variabel per statement.
const CHUNK = 200;

// Zonasi kustem: selaras dengan allocation.py (allow_hazard / allow_reefer).
const ALLOWED_BLOCKS: Record<string, string[]> = {
  TNK: ['Z', 'YY'],
  FLT: ['Z', 'YY'],
  RFR: ['L', 'M', 'Z', 'YY'],
};

function toMlInput(c: z.infer<typeof containerInput>, now = new Date()): DwellInput {
  return {
    container_id: c.id,
    ctr_size: c.size,
    gross_ton: c.weightTon,
    ctr_type: c.ctrType,
    job_del_doctype: c.jobDelDoctype,
    lead_baplie_atb_h: c.leadBaplieAtbHours,
    baplie_hour: now.getHours(),
    arrival_month: now.getMonth() + 1,
    arrival_dow: now.getDay() === 0 ? 6 : now.getDay() - 1,
    yard_block: c.assignedBlockId ?? 'UNKNOWN',
  };
}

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

  /**
   * Ingest manifest BAPLIE: validasi -> inferensi ML -> simpan.
   * Idempoten berdasarkan hash isi; transaksi tunggal.
   * ponytail: staging table ditiadakan, upsert langsung cukup untuk volume ~5k/batch.
   */
  app.post('/api/containers/batch', async (request, reply) => {
    const parsed = batchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        success: false,
        error: 'Format data manifest tidak valid',
        details: parsed.error.format(),
      });
    }
    const items = parsed.data;
    // Blok rekomendasi ML (I..YY) harus ada di yard_blocks: batasi rencana penempatan ke blok nyata
    // agar FK `containers.assigned_block_id` tidak pernah dilanggar oleh blok imajiner.
    const realBlockIds = (await db.select({ id: yardBlocks.id }).from(yardBlocks)).map((b) => b.id);
    if (realBlockIds.length === 0) {
      return reply.status(503).send({ success: false, error: 'Master blok yard kosong; jalankan seeding dulu' });
    }
    const asRealBlock = (b?: string | null) => (b && realBlockIds.includes(b) ? b : undefined);
    const manifestKey = createHash('sha256')
      .update(JSON.stringify(items.map((i) => i.id).sort()))
      .digest('hex');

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
    const now = new Date().toISOString();

// ponytail: chunk kecil karena INSERT multi-baris memakai 17 kolom per baris (SQLite membatasi variabel).
    await db.transaction(async (tx) => {
      await tx.insert(manifestUploads).values({
        manifestKey,
        containerCount: items.length,
        source: 'BAPLIE',
      });

      for (let i = 0; i < items.length; i += CHUNK) {
        await tx
          .insert(containers)
          .values(items.slice(i, i + CHUNK).map((c) => {
            const p = byId.get(c.id);
            return {
              id: c.id,
              containerNumber: c.containerNumber,
              isoCode: c.isoCode,
              size: c.size === 45 ? 40 : c.size,
              weightTon: c.weightTon,
              shippingLine: c.shippingLine,
              destinationPort: c.destinationPort,
              status: c.status,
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
              assignedBlockId: asRealBlock(c.assignedBlockId) ?? asRealBlock(p?.recommended_block) ?? null,
              ctrType: c.ctrType,
              jobDelDoctype: c.jobDelDoctype,
              leadBaplieAtbHours: c.leadBaplieAtbHours,
              createdAt: now,
            };
          })
        )
        .onConflictDoUpdate({
          target: containers.id,
          set: {
            predictedDwellHours: sql`excluded.predicted_dwell_hours`,
            predictedCluster: sql`excluded.predicted_cluster`,
            riskLevel: sql`excluded.risk_level`,
            ciLowHours: sql`excluded.ci_low_hours`,
            ciHighHours: sql`excluded.ci_high_hours`,
            assignedBlockId: sql`excluded.assigned_block_id`,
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

    const affectedBlocks = new Set(
      items.map((i) => asRealBlock(byId.get(i.id)?.recommended_block) ?? asRealBlock(i.assignedBlockId)).filter(Boolean)
    );
    const evaluations = [];
    for (const blockId of affectedBlocks) {
      const s = await evaluateBlockOccupancy(blockId as string);
      if (s) evaluations.push(s);
    }

    // Batasi blok ke kapasitas TEU agar okupansi tidak melebihi 100%.
    // Kontainer yang tidak kebagian ditandai UNASSIGNED agar operator menindak.
    const blockRows = await db.select().from(yardBlocks);
    const capacity = new Map(blockRows.map((b) => [b.id, { cap: b.capacityTeu, used: 0 }]));

    // Hitung terpakai dari seluruh kontainer aktif per blok (sekali baca).
    const all = await db
      .select({ block: containers.assignedBlockId, size: containers.size })
      .from(containers)
      .where(ne(containers.status, 'TRUCK_OUT'));
    for (const c of all) {
      const slot = c.block ? capacity.get(c.block) : undefined;
      if (slot) slot.used += c.size === 40 ? 2 : 1;
    }

    const assigned: Array<{ id: string; block: string | null }> = [];
    const rejected: Array<{ id: string; want: string; reason: string }> = [];
    // FAST dulu agar slot favorit tidak habis untuk kontainer lambat.
    const order = items
      .map((c) => ({ c, p: byId.get(c.id) }))
      .sort((a, b) => (a.p?.cluster_id ?? 1) - (b.p?.cluster_id ?? 1));

    for (const { c, p } of order) {
      const teu = c.size === 40 ? 2 : 1;
      // Tipe TNK/FLT hanya boleh blok hazard, RFR hanya blok ber-power.
      const allowed = ALLOWED_BLOCKS[c.ctrType];
      const isAllowed = (b: string) =>
        capacity.has(b) && (allowed ? allowed.includes(b) : !['Z', 'YY'].includes(b));

      const wanted = [asRealBlock(c.assignedBlockId), asRealBlock(p?.recommended_block)].filter(
        (b): b is string => b != null && isAllowed(b)
      );
      // Urutan: pilihan eksplisit -> rekomendasi model -> blok lain yang diizinkan.
      // Blok hazard diurutkan dulu agar Z tidak "kalah" dari YY saat keduanya sama-sama
      // menerima kontainer berbahaya. Selebihnya urutan rekomendasi model dipertahankan.
      const allowedBlocks = [...capacity.keys()].filter(isAllowed);
      const plan = [...new Set([...wanted, ...allowedBlocks])];

      let target: string | undefined;
      let reason = '';
      for (const b of plan) {
        if (capacity.get(b)!.used + teu <= capacity.get(b)!.cap) {
          target = b;
          break;
        }
        reason = `blok ${b} penuh (${capacity.get(b)!.used}/${capacity.get(b)!.cap} TEU)`;
      }
      if (!target) {
        reason = plan.length
          ? `semua blok yang mengizinkan tipe ${c.ctrType} penuh (${plan.join(', ')})`
          : `tidak ada blok yang mengizinkan tipe ${c.ctrType}`;
      }

      if (target) capacity.get(target)!.used += teu;
      else rejected.push({ id: c.id, want: asRealBlock(c.assignedBlockId) ?? asRealBlock(p?.recommended_block) ?? '-', reason });
      assigned.push({ id: c.id, block: target ?? null });
    }

    // Baris tanpa blok pada batch ini tidak punya slot: kosongkan posisi lama agar Yard 2D
    // tidak menampilkan kontainer yang sebenarnya tidak ditempatkan.
    const unplacedIds = assigned.filter((a) => a.block === null).map((a) => a.id);
    if (unplacedIds.length > 0) {
      for (let i = 0; i < unplacedIds.length; i += 500) {
        const slice = unplacedIds.slice(i, i + 500);
        await db.transaction(async (tx) => {
          for (const id of slice) {
            await tx.update(containers).set({ bay: null, row: null, tier: null }).where(eq(containers.id, id));
          }
        });
      }
    }

    for (let i = 0; i < assigned.length; i += CHUNK) {
      const slice = assigned.slice(i, i + CHUNK);
      await db.transaction(async (tx) => {
        for (const a of slice) {
          await tx.update(containers).set({ assignedBlockId: a.block }).where(eq(containers.id, a.id));
        }
      });
    }

    const unassigned = assigned.filter((a) => a.block === null).map((a) => a.id);

    // Simpan posisi fisik (bay/row/tier) dari alokator ML agar Yard 2D bisa dirender.
    // Kegagalan alokasi tidak boleh menggagalkan ingest — prediksi tetap tersimpan.
    const slotById = new Map<string, { bay: number; row: number; tier: number }>();
    let allocationNote: string | null = null;
    try {
      // Alokator ML memakai DEFAULT_BLOCKS (I..YY); batasi ke blok yang ada agar slot tidak menunjuk blok imajiner.
      const allocItems = items
        .filter((i) => {
          const b = assigned.find((a) => a.id === i.id)?.block;
          return b != null && realBlockIds.includes(b);
        })
        .map((i) => toMlInput(i));
      if (allocItems.length > 0) {
        const alloc = await allocate(allocItems);
        for (const a of alloc.assignments) {
          if (a.bay > 0) {
            // Hanya pakai koordinat (bay/row/tier); blok tetap milik keputusan API agar konsisten.
            slotById.set(a.container_id, { bay: a.bay, row: a.row, tier: a.tier });
          }
        }
      }
    } catch (err) {
      allocationNote = `Alokasi slot ML gagal: ${(err as Error).message}`;
    }

    if (slotById.size > 0) {
      const slots = [...slotById];
      for (let i = 0; i < slots.length; i += CHUNK) {
        const slice = slots.slice(i, i + CHUNK);
        await db.transaction(async (tx) => {
          for (const [id, s] of slice) {
            await tx.update(containers).set({ bay: s.bay, row: s.row, tier: s.tier }).where(eq(containers.id, id));
          }
        });
      }
    }

    return reply.status(201).send({
      success: true,
      inserted: items.length,
      mlLatencyMs: predictions.latency_ms,
      affectedBlocks: [...affectedBlocks],
      blockEvaluations: evaluations,
      unassigned: unassigned.length,
      rejected: rejected.slice(0, 20),
      slotted: slotById.size,
      allocationNote,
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
        unassigned: z
          .enum(['true', 'false'])
          .optional()
          .transform((v) => v === 'true'),
        offset: z.coerce.number().int().min(0).default(0),
        limit: z.coerce.number().min(1).max(500).default(100),
      })
      .parse(request.query ?? {});

    const where = [
      q.block ? eq(containers.assignedBlockId, q.block) : undefined,
      q.cluster ? eq(containers.predictedCluster, q.cluster) : undefined,
      q.unassigned === true ? isNull(containers.assignedBlockId) : q.unassigned === false ? isNotNull(containers.assignedBlockId) : undefined,
      ne(containers.status, 'TRUCK_OUT'),
    ].filter((c): c is NonNullable<typeof c> => c !== undefined);
    const filter = and(...where);

    // total = jumlah baris yang cocok (bukan jumlah baris halaman) — KPI tidak boleh berhenti di 500.
    const [{ total }] = await db.select({ total: sql<number>`count(*)` }).from(containers).where(filter);
    const rows = await db.select().from(containers).where(filter).limit(q.limit).offset(q.offset);

    // origin diturunkan dari prefix id (MNF-* = manifest demo); tanpa kolom/migrasi baru.
    const data = rows.map((r) => ({ ...r, origin: r.id.startsWith('MNF-') ? 'SIMULASI' : 'BAPLIE' }));
    return { success: true, total, count: data.length, offset: q.offset, data };
  });

  /** Satu kontainer — dipakai UI untuk detail yang tidak ada di halaman tabel aktif. */
  app.get('/api/containers/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const [row] = await db.select().from(containers).where(eq(containers.id, id)).limit(1);
    if (!row) return reply.status(404).send({ success: false, error: 'Kontainer tidak ditemukan' });
    return { success: true, data: { ...row, origin: row.id.startsWith('MNF-') ? 'SIMULASI' : 'BAPLIE' } };
  });

  /**
   * Agregat triage seluruh yard (bukan halaman). Tabel di UI difilter per halaman karena
   * payload 1000 baris terlalu berat; angka ringkasan tidak boleh ikut terfilter.
   */
  app.get('/api/containers/summary', async () => {
    const active = ne(containers.status, 'TRUCK_OUT');
    const [counted] = await db
      .select({ count: sql<number>`count(*)` })
      .from(containers)
      .where(active);
    const byCluster = await db
      .select({ cluster: containers.predictedCluster, n: sql<number>`count(*)` })
      .from(containers)
      .where(active)
      .groupBy(containers.predictedCluster);
    const clusters = { FAST: 0, MEDIUM: 0, SLOW: 0, tanpaLabel: 0 };
    for (const r of byCluster) {
      if (r.cluster === 'FAST' || r.cluster === 'MEDIUM' || r.cluster === 'SLOW') clusters[r.cluster] = r.n;
      else clusters.tanpaLabel += r.n;
    }
    return { success: true, data: { total: counted.count, clusters } };
  });

  /**
   * Penugasan ulang blok (massal atau per kontainer). Validasi keras sebelum menulis:
   * blok ada, zonasi tipe kontainer, dan kapasitas TEU blok tujuan cukup.
   * Posisi fisik lama dikosongkan karena slot tidak berlaku lagi di blok baru.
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
        .where(and(eq(containers.assignedBlockId, blockId), ne(containers.status, 'TRUCK_OUT')))
    ).reduce((s, c) => s + (c.size === 40 ? 2 : 1), 0);
    const need = rows
      .filter((r) => r.assignedBlockId !== blockId)
      .reduce((s, r) => s + (r.size === 40 ? 2 : 1), 0);

    if (used + need > block.capacityTeu) {
      return reply.status(409).send({
        success: false,
        error: `Kapasitas blok ${blockId} tidak cukup: ${used}+${need} > ${block.capacityTeu} TEU`,
        used,
        need,
        capacity: block.capacityTeu,
      });
    }

    const affected = rows.filter((r) => r.assignedBlockId !== blockId);
    if (affected.length > 0) {
      for (let i = 0; i < affected.length; i += 500) {
        const slice = affected.slice(i, i + 500);
        await db.transaction(async (tx) => {
          for (const r of slice) {
            await tx
              .update(containers)
              .set({ assignedBlockId: blockId, bay: null, row: null, tier: null })
              .where(eq(containers.id, r.id));
          }
        });
      }
    }

    return { success: true, moved: affected.length, unchanged: rows.length - affected.length, blockId, usedAfter: used + need };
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
