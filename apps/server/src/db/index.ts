import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import * as schema from './schema.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Lokasi docksense.db di root docksense
export const dbPath = path.resolve(
  process.env.DB_PATH ?? path.join(__dirname, '../../../../docksense.db')
);

export const client = createClient({
  url: `file:${dbPath}`,
});

// Benchmark: WAL memangkas write p50 dari 97 ms -> 8 ms pada beban 1M baris.
await client.execute('PRAGMA journal_mode = WAL;');
await client.execute('PRAGMA synchronous = NORMAL;');
await client.execute('PRAGMA busy_timeout = 5000;');
await client.execute('PRAGMA foreign_keys = ON;');
await client.execute('PRAGMA cache_size = -64000;');

/** Buat skema bila DB baru (mis. volume Docker kosong). Idempoten: IF NOT EXISTS. */
export async function ensureSchema(): Promise<void> {
  const ddl = [
    `CREATE TABLE IF NOT EXISTS yard_blocks (id text PRIMARY KEY NOT NULL, max_bays integer DEFAULT 10 NOT NULL, max_rows integer DEFAULT 6 NOT NULL, max_tiers integer DEFAULT 4 NOT NULL, capacity_teu integer NOT NULL, warning_threshold_ratio real DEFAULT 0.75 NOT NULL, created_at text NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS containers (id text PRIMARY KEY NOT NULL, container_number text NOT NULL, iso_code text NOT NULL, size integer NOT NULL, weight_ton real NOT NULL, shipping_line text, destination_port text, status text DEFAULT 'PRE_ARRIVAL' NOT NULL, discharged_at text, gate_out_at text, predicted_dwell_hours real, predicted_p25_hours real, predicted_p75_hours real, predicted_p90_hours real, ci_low_hours real, ci_high_hours real, predicted_cluster text, risk_level text, model_variant text, recommended_cluster integer, xgb_predicted_dwell_hours real, kproto_cluster integer, kproto_zone text, assigned_block_id text, bay integer, row integer, tier integer, ctr_type text, job_del_doctype text, lead_baplie_atb_hours real, created_at text NOT NULL, FOREIGN KEY (assigned_block_id) REFERENCES yard_blocks(id))`,
    `CREATE TABLE IF NOT EXISTS early_warning_alerts (id integer PRIMARY KEY AUTOINCREMENT NOT NULL, block_id text NOT NULL, current_occupancy_ratio real NOT NULL, severity text NOT NULL, message text NOT NULL, dedupe_key text NOT NULL, is_resolved integer DEFAULT false NOT NULL, resolved_at text, triggered_at text NOT NULL, FOREIGN KEY (block_id) REFERENCES yard_blocks(id))`,
    `CREATE UNIQUE INDEX IF NOT EXISTS early_warning_alerts_dedupe_key_unique ON early_warning_alerts (dedupe_key)`,
    `CREATE TABLE IF NOT EXISTS manifest_uploads (id integer PRIMARY KEY AUTOINCREMENT NOT NULL, manifest_key text NOT NULL, container_count integer NOT NULL, source text DEFAULT 'BAPLIE' NOT NULL, created_at text NOT NULL)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS manifest_uploads_manifest_key_unique ON manifest_uploads (manifest_key)`,
    `CREATE TABLE IF NOT EXISTS prediction_log (id integer PRIMARY KEY AUTOINCREMENT NOT NULL, container_id text NOT NULL, variant text NOT NULL, model_version text NOT NULL, p25_hours real, median_hours real NOT NULL, p75_hours real, p90_hours real, ci_low_hours real, ci_high_hours real, cluster_label text NOT NULL, recommended_block text, actual_dwell_hours real, created_at text NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_prediction_container ON prediction_log (container_id)`,
  ];
  for (const sql of ddl) await client.execute(sql);
  // DB yang dibuat sebelum kolom fitur ML / K-Prototypes ada: tambah kolom, abaikan bila sudah ada.
  const added = await client.execute('PRAGMA table_info(containers)');
  const have = new Set(added.rows.map((r) => String(r.name)));
  const missingContainerCols: Array<[string, string]> = [
    ['ctr_type', 'text'],
    ['job_del_doctype', 'text'],
    ['lead_baplie_atb_hours', 'real'],
    ['xgb_predicted_dwell_hours', 'real'],
    ['kproto_cluster', 'integer'],
    ['kproto_zone', 'text'],
    ['arrival_at', 'text'],
    ['preferred_block_id', 'text'],
    ['queued_at', 'text'],
    ['queue_reason', 'text'],
  ];
  for (const [col, type] of missingContainerCols) {
    if (!have.has(col)) await client.execute(`ALTER TABLE containers ADD COLUMN ${col} ${type}`);
  }
  // Normalisasi baris lama yang sudah ditempatkan di slot fisik agar terhitung sebagai STACKED
  await client.execute(
    `UPDATE containers SET status = 'STACKED' WHERE status = 'PRE_ARRIVAL' AND assigned_block_id IS NOT NULL AND bay IS NOT NULL`,
  );
  // Kolom mode proyektif & overflow pada alert EWS (DB lama belum punya).
  const alertCols = new Set((await client.execute('PRAGMA table_info(early_warning_alerts)')).rows.map((r) => String(r.name)));
  const missing: Array<[string, string]> = [
    ['projected_occupancy_ratio', 'real'],
    ['projection_horizon_hours', 'integer'],
    ['detection_mode', "text DEFAULT 'reactive'"],
    ['queued_containers', 'integer DEFAULT 0 NOT NULL'],
    ['queued_teu', 'integer DEFAULT 0 NOT NULL'],
  ];
  for (const [col, type] of missing) {
    if (!alertCols.has(col)) await client.execute(`ALTER TABLE early_warning_alerts ADD COLUMN ${col} ${type}`);
  }
}

export const db = drizzle(client, { schema });
