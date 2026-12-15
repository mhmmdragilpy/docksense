import { sqliteTable, text, integer, real, index } from 'drizzle-orm/sqlite-core';
import { createInsertSchema, createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';

// 1. Master Blok Lapangan Penumpukan (Storage Yard)
export const yardBlocks = sqliteTable('yard_blocks', {
  id: text('id').primaryKey(), // misal: 'BLOCK-A', 'BLOCK-B'
  maxBays: integer('max_bays').notNull().default(10),
  maxRows: integer('max_rows').notNull().default(6),
  maxTiers: integer('max_tiers').notNull().default(4), // Maksimal tumpukan vertikal
  capacityTeu: integer('capacity_teu').notNull(),
  warningThresholdRatio: real('warning_threshold_ratio').notNull().default(0.75), // 75% EWS trigger
  createdAt: text('created_at').notNull().$defaultFn(() => new Date().toISOString()),
});

// 2. Data Peti Kemas (Containers)
export const containers = sqliteTable('containers', {
  id: text('id').primaryKey(), // Case_ID dari event log / manifest
  containerNumber: text('container_number').notNull(),
  isoCode: text('iso_code').notNull(), // '20GP' (1 TEU) atau '40HC' (2 TEU)
  size: integer('size').notNull(), // 20 atau 40
  weightTon: real('weight_ton').notNull(),
  // Fitur ML yang benar-benar dipakai model (toMlInput). Disimpan agar prediksi bisa dijelaskan.
  ctrType: text('ctr_type'),
  jobDelDoctype: text('job_del_doctype'),
  leadBaplieAtbHours: real('lead_baplie_atb_hours'),
  shippingLine: text('shipping_line'),
  destinationPort: text('destination_port'),

  // Status Siklus Logistik
  status: text('status').notNull().default('PRE_ARRIVAL'), // PRE_ARRIVAL | DISCHARGED | STACKED | QUEUED | TRUCK_OUT
  arrivalAt: text('arrival_at'), // ISO Timestamp kedatangan (ts_stack / ts_vessel_atb)
  dischargedAt: text('discharged_at'), // ISO Timestamp
  gateOutAt: text('gate_out_at'),
  preferredBlockId: text('preferred_block_id'), // Blok target sebelum masuk antrean overflow
  queuedAt: text('queued_at'), // ISO Timestamp masuk Daftar Antrean Overflow
  queueReason: text('queue_reason'), // Alasan masuk antrean overflow (kapasitas blok penuh)

  // Hasil Inferensi Machine Learning
  predictedDwellHours: real('predicted_dwell_hours'), // q50 LightGBM quantile
  predictedP25Hours: real('predicted_p25_hours'),
  predictedP75Hours: real('predicted_p75_hours'),
  predictedP90Hours: real('predicted_p90_hours'),
  ciLowHours: real('ci_low_hours'),
  ciHighHours: real('ci_high_hours'),
  predictedCluster: text('predicted_cluster'), // 'FAST' | 'MEDIUM' | 'SLOW'
  riskLevel: text('risk_level'), // 'LOW' | 'MEDIUM' | 'HIGH'
  modelVariant: text('model_variant'), // 'pre_arrival_strict' | ...
  recommendedCluster: integer('recommended_cluster'), // 0 | 1 | 2
  // Hasil pembanding XGBoost & klasterisasi live K-Prototypes (Persamaan 2.8 Proposal)
  xgbPredictedDwellHours: real('xgb_predicted_dwell_hours'),
  kprotoCluster: integer('kproto_cluster'), // 0 | 1 | 2
  kprotoZone: text('kproto_zone'), // 'FAST' | 'MEDIUM' | 'SLOW'

  // Penempatan Fisik di Yard Slot
  assignedBlockId: text('assigned_block_id').references(() => yardBlocks.id),
  bay: integer('bay'),
  row: integer('row'),
  tier: integer('tier'),

  createdAt: text('created_at').notNull().$defaultFn(() => new Date().toISOString()),
});

// 3. Riwayat Notifikasi Sistem Peringatan Dini (EWS Alerts)
export const earlyWarningAlerts = sqliteTable('early_warning_alerts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  blockId: text('block_id').notNull().references(() => yardBlocks.id),
  currentOccupancyRatio: real('current_occupancy_ratio').notNull(),
  severity: text('severity').notNull(), // 'WARNING' (75-84%) | 'CRITICAL' (85-100%) | 'OVERFLOW' (>100% / antrean)
  message: text('message').notNull(),
  queuedContainers: integer('queued_containers').notNull().default(0),
  queuedTeu: integer('queued_teu').notNull().default(0),
  // Satu alert aktif per blok+severity. Mencegah spam karena EWS dievaluasi berulang.
  dedupeKey: text('dedupe_key').notNull().unique(),
  // Mode proyektif: okupansi yang diperkirakan H jam ke depan. Null = alert reaktif (kondisi sekarang).
  projectedOccupancyRatio: real('projected_occupancy_ratio'),
  projectionHorizonHours: integer('projection_horizon_hours'),
  // 'reactive' = blok sudah lewat ambang | 'projected' = diperkirakan lewat ambang dalam H jam.
  detectionMode: text('detection_mode').notNull().default('reactive'),
  isResolved: integer('is_resolved', { mode: 'boolean' }).notNull().default(false),
  resolvedAt: text('resolved_at'),
  triggeredAt: text('triggered_at').notNull().$defaultFn(() => new Date().toISOString()),
});

// 4. Audit log prediksi (dipakai untuk feedback loop & evaluasi model)
export const predictionLog = sqliteTable('prediction_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  containerId: text('container_id').notNull(),
  variant: text('variant').notNull(),
  modelVersion: text('model_version').notNull(),
  p25Hours: real('p25_hours'),
  medianHours: real('median_hours').notNull(),
  p75Hours: real('p75_hours'),
  p90Hours: real('p90_hours'),
  ciLowHours: real('ci_low_hours'),
  ciHighHours: real('ci_high_hours'),
  clusterLabel: text('cluster_label').notNull(),
  recommendedBlock: text('recommended_block'),
  actualDwellHours: real('actual_dwell_hours'), // diisi setelah TRUCK_OUT
  createdAt: text('created_at').notNull().$defaultFn(() => new Date().toISOString()),
}, (t) => ({
  byContainer: index('idx_prediction_container').on(t.containerId),
}));

// 5. Idempotensi unggahan manifest (BAPLIE)
export const manifestUploads = sqliteTable('manifest_uploads', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  manifestKey: text('manifest_key').notNull().unique(), // hash isi batch
  containerCount: integer('container_count').notNull(),
  source: text('source').notNull().default('BAPLIE'),
  createdAt: text('created_at').notNull().$defaultFn(() => new Date().toISOString()),
});

// Zod schemas untuk validasi input dan types
export const insertYardBlockSchema = createInsertSchema(yardBlocks);
export const selectYardBlockSchema = createSelectSchema(yardBlocks);
export type YardBlock = z.infer<typeof selectYardBlockSchema>;
export type NewYardBlock = z.infer<typeof insertYardBlockSchema>;

export const insertContainerSchema = createInsertSchema(containers);
export const selectContainerSchema = createSelectSchema(containers);
export type Container = z.infer<typeof selectContainerSchema>;
export type NewContainer = z.infer<typeof insertContainerSchema>;

export const insertAlertSchema = createInsertSchema(earlyWarningAlerts);
export const selectAlertSchema = createSelectSchema(earlyWarningAlerts);
export type EarlyWarningAlert = z.infer<typeof selectAlertSchema>;

export const insertPredictionLogSchema = createInsertSchema(predictionLog);
export type PredictionLogEntry = z.infer<typeof insertPredictionLogSchema>;
export const insertManifestUploadSchema = createInsertSchema(manifestUploads);
export type ManifestUpload = z.infer<typeof insertManifestUploadSchema>;
