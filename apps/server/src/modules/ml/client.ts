/**
 * Klien ML Engine (services/ml-engine, FastAPI).
 * Kontrak respons lihat services/ml-engine/main.py.
 */

const ML_URL = process.env.ML_ENGINE_URL ?? 'http://127.0.0.1:8000';
const TIMEOUT_MS = Number(process.env.ML_ENGINE_TIMEOUT_MS ?? 45_000);
const MAX_BATCH = 5000;

export interface DwellInput {
  container_id: string;
  ctr_size: number;
  gross_ton: number;
  ctr_type: string;
  job_del_doctype?: string;
  lead_baplie_atb_h?: number;
  baplie_hour?: number;
  arrival_month?: number;
  arrival_dow?: number;
  yard_block?: string;
  shipping_line?: string;
  discharge_hours?: number | null;
}

export interface DwellPrediction {
  container_id: string;
  variant: string;
  model_version: string;
  predicted_dwell_hours: number;
  predicted_dwell_days: number;
  quantiles: Record<string, number>;
  interval: { confidence: number; low_hours: number; high_hours: number };
  cluster_id: number;
  cluster_label: 'FAST' | 'MEDIUM' | 'SLOW';
  risk: 'LOW' | 'MEDIUM' | 'HIGH';
  recommended_block: string;
  rationale: string;
  xgb_predicted_dwell_hours?: number | null;
  lgb_median_dwell_hours?: number | null;
  kproto_cluster_id?: number | null;
  kproto_zone?: 'FAST' | 'MEDIUM' | 'SLOW' | null;
  kproto_recommended_block?: string | null;
  kproto_distance?: number | null;
  timestamp: string;
}

export interface SlotAssignment {
  container_id: string;
  block_id: string;
  bay: number;
  row: number;
  tier: number;
  label: string;
  risk: string;
  rationale: string;
}

export class MLEngineError extends Error {
  constructor(message: string, readonly status?: number, readonly detail?: unknown) {
    super(message);
    this.name = 'MLEngineError';
  }
}

async function call<T>(path: string, init: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${ML_URL}${path}`, { ...init, signal: controller.signal });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      throw new MLEngineError(`ML engine ${path} gagal (HTTP ${res.status})`, res.status, body);
    }
    return body as T;
  } catch (err) {
    if (err instanceof MLEngineError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new MLEngineError(`ML engine timeout setelah ${TIMEOUT_MS}ms`, 504);
    }
    throw new MLEngineError(`ML engine tidak terjangkau di ${ML_URL}: ${(err as Error).message}`, 503);
  } finally {
    clearTimeout(timer);
  }
}

export async function health(): Promise<{ status: string; variant: string }> {
  return call('/health', { method: 'GET' });
}

export async function modelInfo(): Promise<Record<string, unknown>> {
  return call('/model-info', { method: 'GET' });
}

export async function evaluationSummary(): Promise<Record<string, unknown>> {
  return call('/evaluation/summary', { method: 'GET' });
}

export async function comparePredict(container: DwellInput): Promise<Record<string, unknown>> {
  return call('/predict/compare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(container),
  });
}

export async function predictDwell(container: DwellInput): Promise<DwellPrediction> {
  return call('/predict/dwell-time', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(container),
  });
}

export async function predictBatch(items: DwellInput[]): Promise<{
  total: number;
  data: DwellPrediction[];
  latency_ms: number;
}> {
  if (items.length === 0) throw new MLEngineError('Batch kosong', 400);
  if (items.length > MAX_BATCH) throw new MLEngineError(`Batch melebihi ${MAX_BATCH}`, 400);

  // Chunking agar payload & memori API tetap wajar
  const chunks: DwellInput[][] = [];
  for (let i = 0; i < items.length; i += MAX_BATCH) chunks.push(items.slice(i, i + MAX_BATCH));

  const results: DwellPrediction[] = [];
  let latency = 0;
  for (const chunk of chunks) {
    const r = await call<{ total: number; data: DwellPrediction[]; latency_ms: number }>(
      '/predict/batch',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ containers: chunk }),
      }
    );
    results.push(...r.data);
    latency += r.latency_ms;
  }
  return { total: results.length, data: results, latency_ms: Number(latency.toFixed(2)) };
}

export async function allocate(items: DwellInput[]): Promise<{
  assignments: SlotAssignment[];
  occupancy: Array<Record<string, unknown>>;
  notes: string[];
}> {
  return call('/allocate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ containers: items }),
  });
}
