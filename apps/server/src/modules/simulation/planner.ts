import type { DwellPrediction } from '../ml/client.js';
import { exitProbability } from '../alerts/projection.js';

export type ZoneCluster = 'FAST' | 'MEDIUM' | 'SLOW';
export type FifoBasis = 'ts_stack' | 'ts_vessel_atb';
export type InitialContainerState = 'IN_YARD' | 'ARRIVING' | 'WAITING_DISCHARGE';
export type SimEwsStatus = 'NORMAL' | 'WARNING' | 'CRITICAL' | 'OVERFLOW';
export type CapacityPresetMode = 'safe' | 'warning' | 'overflow' | 'preset_default' | 'custom';

export interface ManifestContainerInput {
  id: string;
  containerNumber: string;
  isoCode: string;
  size: number;
  weightTon: number;
  shippingLine?: string;
  destinationPort?: string;
  status: 'PRE_ARRIVAL' | 'DISCHARGED' | 'STACKED' | 'QUEUED' | 'TRUCK_OUT';
  ctrType: 'DRY' | 'RFR' | 'TNK' | 'O/T' | 'OVD' | 'FLT';
  jobDelDoctype: 'SPPB' | 'BC23' | 'LAIN2' | 'BCF26' | 'PLP' | 'LELANG' | 'TMBLU' | 'NNMITA';
  leadBaplieAtbHours: number;
  assignedBlockId?: string;
  orderRef?: string;
  baplieHour?: number;
  arrivalMonth?: number;
  arrivalDow?: number;
  // Metadata kronologis aman (untuk Manual FIFO & gelombang EWS; BUKAN fitur bocor)
  baplieAt?: string | null;
  vesselAtbAt?: string | null;
  dischargedAt?: string | null;
  stackedAt?: string | null;
  initialState?: InitialContainerState;
  sourceYardBlock?: string | null;
  /** Hanya dipakai pasca-prediksi untuk validasi historis (TIDAK pernah dikirim ke ML engine). */
  actualDwellHours?: number | null;
  actualStackDwellHours?: number | null;
  actualExitAt?: string | null;
}

export interface SimulationOptions {
  capacityPreset?: CapacityPresetMode;
  bays?: number;
  rows?: number;
  tiers?: number;
  capacityTeu?: number;
  includeBaseline?: boolean;
  fifoBasis?: FifoBasis;
  warningRatio?: number;
  criticalRatio?: number;
  horizonHours?: number;
}

export interface SlotPlacement {
  blockId: string;
  zoneLabel: string;
  bay: number;
  row: number;
  tier: number;
  blockingContainers: string[];
  rehandlingMoves: number;
  actualBlockingContainers?: string[];
  actualRehandlingMoves?: number | null;
}

export interface OverflowQueueEntry {
  queuePosition: number;
  id: string;
  containerNumber: string;
  shippingLine: string;
  companyName: string;
  orderRef: string;
  size: number;
  teu: number;
  isoCode: string;
  initialState: InitialContainerState;
  baplieAt: string | null;
  vesselAtbAt: string | null;
  stackedAt: string | null;
  arrivalAt: string | null;
  fifoSequence: number;
  predictedDwellHours: number;
  cluster: ZoneCluster;
  targetZone: string;
  sourceYardBlock: string | null;
  reason: string;
}

export interface SimulationEwsReport {
  status: SimEwsStatus;
  warningThresholdRatio: number;
  criticalThresholdRatio: number;
  horizonHours: number;
  physicalSlots: number;
  maxSlots: number;
  physicalTeu: number;
  demandTeu: number;
  capacityTeu: number;
  baselineCount: number;
  baselineTeu: number;
  arrivingCount: number;
  waitingWaveCount: number;
  waitingWaveTeu: number;
  placedCount: number;
  placedTeu: number;
  queuedCount: number;
  queuedTeu: number;
  physicalRatio: number;
  demandRatio: number;
  expectedDeparturesTeu: number;
  incomingWaveTeu: number;
  projectedTeu: number;
  projectedRatio: number;
  rising: boolean;
  bindingConstraint: 'SLOTS' | 'TEU' | 'BOTH' | 'NONE';
  message: string;
}

export interface SimulationBlockSummary {
  blockId: string;
  zoneLabel: string;
  placedCount: number;
  placedTeu: number;
  baselineCount: number;
  queuedCount: number;
  capacitySlots: number;
  capacityTeu: number;
  occupancyPct: number;
  status: SimEwsStatus;
}

export interface ContainerPlanDiff {
  id: string;
  containerNumber: string;
  shippingLine: string;
  companyName: string;
  orderRef: string;
  isoCode: string;
  size: number;
  teu: number;
  weightTon: number;
  ctrType: string;
  jobDelDoctype: string;
  leadBaplieAtbHours: number;
  status: string;
  initialState: InitialContainerState;
  sourceYardBlock: string | null;
  baplieAt: string | null;
  vesselAtbAt: string | null;
  dischargedAt: string | null;
  stackedAt: string | null;
  fifoSequence: number;
  fifoSortTimestamp: string | null;
  queued: boolean;
  queuePosition: number | null;
  queueReason: string | null;
  predictedDwellHours: number;
  predictedP25Hours: number;
  predictedP75Hours: number;
  predictedP90Hours: number;
  ciLowHours: number;
  ciHighHours: number;
  xgbPredictedDwellHours: number | null;
  actualDwellHours: number | null;
  actualExitAt: string | null;
  lgbMinusXgbHours: number | null;
  lgbAbsErrorHours: number | null;
  xgbAbsErrorHours: number | null;
  cluster: ZoneCluster;
  xgbCluster: ZoneCluster;
  zoneDisagreement: boolean;
  slotDiffLgbVsXgb: boolean;
  kprotoCluster: number | null;
  kprotoZone: ZoneCluster | null;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  manualSlot: SlotPlacement | null;
  xgbSlot: SlotPlacement | null;
  dockSenseSlot: SlotPlacement | null;
  movesSaved: number;
  movedPosition: boolean;
}

export interface CompanyOrderBreakdown {
  shippingLine: string;
  companyName: string;
  orderRef: string;
  containerCount: number;
  placedCount: number;
  queuedCount: number;
  teu: number;
  size20Count: number;
  size40Count: number;
  avgDwellHours: number;
  minDwellHours: number;
  maxDwellHours: number;
  manualRehandlingMoves: number;
  dockSenseRehandlingMoves: number;
  movesSaved: number;
  savedMinutes: number;
  manualBlockedCount: number;
  dockSenseBlockedCount: number;
  zones: { FAST: number; MEDIUM: number; SLOW: number };
  containerIds: string[];
  containerNumbers: string[];
}

export interface AlgorithmEvalSummary {
  modelLabel: string;
  avgDwellHours: number;
  zones: { FAST: number; MEDIUM: number; SLOW: number };
  plannedRehandlingMoves: number;
  plannedBlockedContainers: number;
  plannedExtraMinutes: number;
  actualRehandlingMoves: number | null;
  actualBlockedContainers: number | null;
  actualExtraMinutes: number | null;
  batchMaeHours: number | null;
  batchSpearmanRho: number | null;
  zoneSpilloverCount: number;
  supportsQuantileInterval: boolean;
}

export interface AlgorithmComparison {
  hasGroundTruth: boolean;
  lightgbm: AlgorithmEvalSummary;
  xgboost: AlgorithmEvalSummary;
  manualActualRehandlingMoves: number | null;
  manualActualBlockedContainers: number | null;
  manualActualExtraMinutes: number | null;
  meanAbsPredictionDiffHours: number;
  maxAbsPredictionDiffHours: number;
  zoneDisagreementCount: number;
  slotDisagreementCount: number;
  topDivergentContainerIds: string[];
}

export interface BatchPlanComparison {
  fifoBasis: FifoBasis;
  capacityPreset: CapacityPresetMode;
  placementMode: 'online_sequential';
  safetyCheck: {
    iso668Compliant: boolean;
    mixedSizeViolations: number;
    ruleLabel: string;
    stacks20ft: number;
    stacks40ft: number;
  };
  grid: {
    bays: number;
    rows: number;
    tiers: number;
    fastBayEnd: number;
    mediumBayEnd: number;
    totalGroundSlots: number;
    totalCapacitySlots: number;
    capacityTeu: number;
    peakUtilizationPct: number;
    demandUtilizationPct: number;
  };
  ews: SimulationEwsReport;
  overflowQueue: OverflowQueueEntry[];
  blockBreakdown: SimulationBlockSummary[];
  summary: {
    totalContainers: number;
    placedContainers: number;
    queuedContainers: number;
    baselineContainers: number;
    waitingWaveContainers: number;
    totalTeu: number;
    placedTeu: number;
    queuedTeu: number;
    companyCount: number;
    manualRehandlingMoves: number;
    xgbRehandlingMoves: number;
    dockSenseRehandlingMoves: number;
    movesSaved: number;
    rehandlingReductionPct: number;
    manualBlockedContainers: number;
    xgbBlockedContainers: number;
    dockSenseBlockedContainers: number;
    manualExtraMinutes: number;
    xgbExtraMinutes: number;
    dockSenseExtraMinutes: number;
    savedMinutes: number;
    avgDwellHours: number;
    zones: { FAST: number; MEDIUM: number; SLOW: number };
  };
  algorithmComparison: AlgorithmComparison;
  companyBreakdown: CompanyOrderBreakdown[];
  containers: ContainerPlanDiff[];
}

const MINUTES_PER_REHANDLING_MOVE = 2.5;

const COMPANY_NAMES: Record<string, string> = {
  MSKU: 'Maersk Line',
  MRKU: 'Maersk Line',
  CMAU: 'CMA CGM',
  TCLU: 'Triton / TAL',
  TRHU: 'Triton International',
  TEMU: 'Textainer Marine',
  OOLU: 'OOCL Shipping',
  MEDU: 'MSC Mediterranean',
  MSCU: 'MSC Mediterranean',
  CAIU: 'CAI International',
  ONEU: 'Ocean Network Express',
  HLXU: 'Hapag-Lloyd',
  COSU: 'COSCO Shipping',
  EGHU: 'Evergreen Marine',
  AKLU: 'AKL Logistics',
  ALQU: 'ALQ Lines',
  AMFU: 'AMF Maritime',
  APHU: 'APL / Neptune',
  TCNU: 'Triton Container',
  TGBU: 'Textainer Global',
  SEGU: 'Seaco Global',
  FCIU: 'Florens Container',
  EITU: 'Evergreen International',
  BMOU: 'Beacon Intermodal',
  GESU: 'SeaCube Container',
  WHLU: 'Wan Hai Lines',
  YMLU: 'Yang Ming Marine',
  SITU: 'SITC Container Lines',
  KMTU: 'KMTC Line',
  EMCU: 'Evergreen Marine Corp',
  CSNU: 'COSCO Shipping Lines',
};

export function resolveCompanyName(code: string): string {
  const k = code.trim().toUpperCase().slice(0, 4);
  return COMPANY_NAMES[k] ?? `Perusahaan ${k || 'UMUM'}`;
}

interface InternalItem {
  input: ManifestContainerInput;
  originalIndex: number;
  shippingLine: string;
  companyName: string;
  orderRef: string;
  teu: number;
  initialState: InitialContainerState;
  baplieAt: string | null;
  vesselAtbAt: string | null;
  dischargedAt: string | null;
  stackedAt: string | null;
  fifoSortTimestamp: string | null;
  fifoSortMs: number;
  arrivalOffsetHours: number;
  actualExitOffsetHours: number | null;
  q50: number;
  q25: number;
  q75: number;
  q90: number;
  ciLow: number;
  ciHigh: number;
  xgb: number | null;
  actual: number | null;
  actualExitAt: string | null;
  cluster: ZoneCluster;
  xgbCluster: ZoneCluster;
  kprotoCluster: number | null;
  kprotoZone: ZoneCluster | null;
  risk: 'LOW' | 'MEDIUM' | 'HIGH';
}

interface StackEntry {
  id: string;
  estExitHours: number;
  tier: number;
}

function zoneFromPointHours(h: number): ZoneCluster {
  if (h <= 36) return 'FAST';
  if (h <= 72) return 'MEDIUM';
  return 'SLOW';
}

function parseTimestampMs(ts?: string | null): number | null {
  if (!ts) return null;
  const ms = Date.parse(ts);
  return Number.isFinite(ms) ? ms : null;
}

function resolveFifoTimestamp(item: ManifestContainerInput, basis: FifoBasis): string | null {
  if (basis === 'ts_vessel_atb') {
    return item.vesselAtbAt ?? item.baplieAt ?? item.stackedAt ?? item.dischargedAt ?? null;
  }
  return item.stackedAt ?? item.dischargedAt ?? item.vesselAtbAt ?? item.baplieAt ?? null;
}

function computeSpearmanRho(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 3) return null;
  const toRanks = (vals: number[]) => {
    const indexed = vals.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const ranks = new Array<number>(n);
    let i = 0;
    while (i < n) {
      let j = i;
      while (j + 1 < n && indexed[j + 1].v === indexed[i].v) j++;
      const avgRank = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) ranks[indexed[k].i] = avgRank;
      i = j + 1;
    }
    return ranks;
  };
  const rx = toRanks(xs);
  const ry = toRanks(ys);
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const vx = rx[i] - mx;
    const vy = ry[i] - my;
    num += vx * vy;
    dx += vx * vx;
    dy += vy * vy;
  }
  const den = Math.sqrt(dx * dy);
  return den > 0 ? Number((num / den).toFixed(4)) : null;
}

function blockForBay(bay: number, fastEnd: number, medEnd: number): { blockId: string; zoneLabel: string } {
  if (bay <= fastEnd) return { blockId: 'I', zoneLabel: 'Blok I · Zona Cepat (Dekat Gate)' };
  if (bay <= medEnd) return { blockId: 'L', zoneLabel: 'Blok L · Zona Sedang (Tengah)' };
  return { blockId: 'P', zoneLabel: 'Blok P · Zona Lambat (Penyangga)' };
}

function computeBlockingForStacks(
  placements: Map<string, { blockId: string; zoneLabel: string; bay: number; row: number; tier: number }>,
  byId: Map<string, InternalItem>,
  hasActual: boolean,
): Map<string, SlotPlacement> {
  const stacks = new Map<
    string,
    Array<{ id: string; tier: number; plannedExitH: number; actualExitH: number | null; num: string }>
  >();

  for (const [id, pos] of placements) {
    const it = byId.get(id)!;
    const key = `${pos.bay}:${pos.row}`;
    const list = stacks.get(key) ?? [];
    list.push({
      id,
      tier: pos.tier,
      plannedExitH: it.arrivalOffsetHours + it.q50,
      actualExitH: it.actualExitOffsetHours,
      num: it.input.containerNumber,
    });
    stacks.set(key, list);
  }

  const result = new Map<string, SlotPlacement>();
  for (const [, list] of stacks) {
    list.sort((a, b) => a.tier - b.tier);
    for (let i = 0; i < list.length; i++) {
      const cur = list[i];
      // Evaluasi re-handling terhadap waktu keluar terestimasi (arrivalOffset + q50)
      const blockers = list
        .slice(i + 1)
        .filter((above) => above.plannedExitH > cur.plannedExitH + 0.5)
        .sort((a, b) => b.tier - a.tier)
        .map((above) => above.num);

      // Validasi pasca-prediksi terhadap realisasi keluar fisik (ts_unstack_to_truck)
      let actualBlockers: string[] | undefined;
      let actualMoves: number | null = null;
      if (hasActual && cur.actualExitH != null) {
        actualBlockers = list
          .slice(i + 1)
          .filter((above) => above.actualExitH != null && above.actualExitH > cur.actualExitH! + 0.5)
          .sort((a, b) => b.tier - a.tier)
          .map((above) => above.num);
        actualMoves = actualBlockers.length;
      }

      const pos = placements.get(cur.id)!;
      result.set(cur.id, {
        ...pos,
        blockingContainers: blockers,
        rehandlingMoves: blockers.length,
        ...(hasActual ? { actualBlockingContainers: actualBlockers ?? [], actualRehandlingMoves: actualMoves } : {}),
      });
    }
  }
  return result;
}

/**
 * Menghitung perbandingan penempatan 3-arah SECARA ONLINE SEQUENTIAL pada kapasitas terkunci:
 * 1) SEBELUM: Manual Blind FIFO (berdasarkan timestamp kedatangan nyata `ts_stack` / `ts_vessel_atb`)
 * 2) PEMBANDING: XGBoost Point Prediction + Ambang Statis 36/72 jam (Online LIFO + soft spillover)
 * 3) UTAMA: Dock-Sense LightGBM Quantile + K-Prototypes (Online LIFO + soft spillover)
 *
 * Kapasitas fisik (Slots & TEU) ditegakkan identik untuk ketiga strategi: begitu kapasitas penuh,
 * kontainer berikutnya masuk secara deterministik ke `overflowQueue[]` & memicu status EWS.
 */
export function buildBeforeAfterPlan(
  rawItems: ManifestContainerInput[],
  predictions: DwellPrediction[],
  options: SimulationOptions = {},
): BatchPlanComparison {
  const fifoBasis: FifoBasis = options.fifoBasis ?? 'ts_stack';
  const includeBaseline = options.includeBaseline ?? true;
  const warningRatio = options.warningRatio ?? 0.75;
  const criticalRatio = options.criticalRatio ?? 0.85;
  const horizonHours = options.horizonHours ?? 6;
  const capacityPreset: CapacityPresetMode = options.capacityPreset ?? 'safe';

  const items = includeBaseline
    ? rawItems
    : rawItems.filter((it) => (it.initialState ?? (it.status === 'STACKED' ? 'IN_YARD' : 'ARRIVING')) !== 'IN_YARD');
  const effectiveItems = items.length > 0 ? items : rawItems;

  const predById = new Map(predictions.map((p) => [p.container_id, p]));

  // Bangun item internal dan hitung referensi t=0 kronologis
  const draft: InternalItem[] = effectiveItems.map((input, originalIndex) => {
    const p = predById.get(input.id);
    const sline = (input.shippingLine ?? input.containerNumber.slice(0, 4)).trim().toUpperCase().slice(0, 4);
    const zone: ZoneCluster = p?.kproto_zone ?? p?.cluster_label ?? 'MEDIUM';
    const q50 = p?.predicted_dwell_hours ?? 45;
    const xgb = p?.xgb_predicted_dwell_hours ?? null;
    const xgbZone: ZoneCluster = zoneFromPointHours(xgb ?? q50);
    const orderRef = input.orderRef?.trim() || `ORD-${sline}-BATCH`;
    const initialState: InitialContainerState =
      input.initialState ?? (input.status === 'STACKED' ? 'IN_YARD' : 'ARRIVING');
    const fifoTs = resolveFifoTimestamp(input, fifoBasis);
    const fifoMs = parseTimestampMs(fifoTs) ?? originalIndex * 60_000;
    const actualDwell =
      input.actualDwellHours != null && Number.isFinite(input.actualDwellHours) ? input.actualDwellHours : null;

    return {
      input,
      originalIndex,
      shippingLine: sline,
      companyName: resolveCompanyName(sline),
      orderRef,
      teu: input.size >= 40 ? 2 : 1,
      initialState,
      baplieAt: input.baplieAt ?? null,
      vesselAtbAt: input.vesselAtbAt ?? null,
      dischargedAt: input.dischargedAt ?? null,
      stackedAt: input.stackedAt ?? null,
      fifoSortTimestamp: fifoTs,
      fifoSortMs: fifoMs,
      arrivalOffsetHours: 0,
      actualExitOffsetHours: null,
      q50,
      q25: p?.quantiles.q25 ?? 28,
      q75: p?.quantiles.q75 ?? 68,
      q90: p?.quantiles.q90 ?? 98,
      ciLow: p?.interval.low_hours ?? 28,
      ciHigh: p?.interval.high_hours ?? 106,
      xgb,
      actual: actualDwell,
      actualExitAt: input.actualExitAt ?? null,
      cluster: zone,
      xgbCluster: xgbZone,
      kprotoCluster: p?.kproto_cluster_id ?? null,
      kprotoZone: p?.kproto_zone ?? null,
      risk: p?.risk ?? 'MEDIUM',
    };
  });

  // Urutan kedatangan FIFO kronologis: IN_YARD eksisting masuk lebih dulu, diikuti ARRIVING & WAITING berdasarkan timestamp
  const stateRank = (s: InitialContainerState) => (s === 'IN_YARD' ? 0 : s === 'ARRIVING' ? 1 : 2);
  const normalized = [...draft].sort(
    (a, b) =>
      stateRank(a.initialState) - stateRank(b.initialState) ||
      a.fifoSortMs - b.fifoSortMs ||
      a.originalIndex - b.originalIndex,
  );

  // Normalisasi arrivalOffsetHours relatif terhadap kedatangan pertama (untuk evaluasi konflik keluar realistis)
  const validMs = normalized
    .map((x) => parseTimestampMs(x.stackedAt ?? x.vesselAtbAt))
    .filter((v): v is number => v != null);
  const minMs = validMs.length > 0 ? Math.min(...validMs) : 0;

  for (const it of normalized) {
    const stackMs = parseTimestampMs(it.stackedAt ?? it.vesselAtbAt);
    it.arrivalOffsetHours = stackMs != null ? Math.max(0, (stackMs - minMs) / 3_600_000) : 0;
    const exitMs = parseTimestampMs(it.actualExitAt);
    if (exitMs != null && validMs.length > 0) {
      it.actualExitOffsetHours = (exitMs - minMs) / 3_600_000;
    } else if (it.actual != null) {
      it.actualExitOffsetHours = it.arrivalOffsetHours + it.actual;
    }
  }

  const byId = new Map(normalized.map((it) => [it.input.id, it]));
  const n = normalized.length;
  const totalTeu = normalized.reduce((s, x) => s + x.teu, 0);
  const hasGroundTruth = n > 0 && normalized.every((x) => x.actual != null);

  // Tentukan dimensi grid & kapasitas terkunci (TEU + Slot Fisik)
  const tiers = Math.max(2, Math.min(6, options.tiers ?? 4));
  let rows = options.rows ?? (n > 120 ? 6 : 3);
  rows = Math.max(2, Math.min(12, rows));

  let targetSlots: number;
  let capacityTeu: number;

  if ((capacityPreset === 'custom' || capacityPreset === 'preset_default') && (options.capacityTeu || options.bays)) {
    const baysArg = options.bays ?? Math.max(3, Math.ceil((options.capacityTeu ?? totalTeu) / (rows * tiers * 1.5)));
    targetSlots = baysArg * rows * tiers;
    capacityTeu = options.capacityTeu ?? Math.round(targetSlots * 1.5);
  } else if (capacityPreset === 'overflow') {
    // Sengaja kunci di ~76% permintaan agar ~24% kontainer terbukti masuk Daftar Antrean Overflow
    targetSlots = Math.max(rows * tiers * 3, Math.floor(n * 0.76));
    capacityTeu = Math.max(18, Math.floor(totalTeu * 0.76));
  } else if (capacityPreset === 'warning') {
    // Kunci di ~81% okupansi (zona WASPADA 75–84%, 0 antrean)
    targetSlots = Math.max(rows * tiers * 3, Math.ceil(n / 0.81));
    capacityTeu = Math.max(24, Math.ceil(totalTeu / 0.81));
  } else {
    // 'safe' (~58% okupansi AMAN, 0 antrean)
    targetSlots = Math.max(rows * tiers * 3, Math.ceil(n / 0.58));
    capacityTeu = Math.max(36, Math.ceil(totalTeu / 0.58));
  }

  const totalBays = options.bays && (capacityPreset === 'custom' || capacityPreset === 'preset_default')
    ? Math.max(3, options.bays)
    : Math.max(3, Math.ceil(targetSlots / (rows * tiers)));

  const totalGroundSlots = totalBays * rows;
  const totalCapacitySlots = totalGroundSlots * tiers;

  // Pembagian 3 zona bay proporsional berdasarkan distribusi klaster LightGBM
  const fastCount = normalized.filter((x) => x.cluster === 'FAST').length;
  const medCount = normalized.filter((x) => x.cluster === 'MEDIUM').length;
  const fastShare = n > 0 ? fastCount / n : 1 / 3;
  const medShare = n > 0 ? medCount / n : 1 / 3;

  const fastBays = Math.max(1, Math.min(totalBays - 2, Math.round(totalBays * Math.max(0.2, Math.min(0.5, fastShare)))));
  const medBays = Math.max(1, Math.min(totalBays - fastBays - 1, Math.round(totalBays * Math.max(0.2, Math.min(0.5, medShare)))));
  const fastBayEnd = fastBays;
  const mediumBayEnd = fastBays + medBays;

  // Kapasitas seragam (head-of-line FIFO overflow) + jaminan slot homogen ISO 668 (20ft & 40ft tidak pernah dicampur dalam 1 tumpukan vertikal)
  const accepted: InternalItem[] = [];
  const overflowQueue: OverflowQueueEntry[] = [];
  let acceptedTeu = 0;
  let accepted20 = 0;
  let accepted40 = 0;
  let slotsHit = false;
  let teuHit = false;
  let queueTriggered = false;

  normalized.forEach((it, idx) => {
    const fifoSeq = idx + 1;
    const is40 = it.input.size >= 40;
    const next20 = accepted20 + (is40 ? 0 : 1);
    const next40 = accepted40 + (is40 ? 1 : 0);
    const reqHomogeneousStacks = Math.ceil(next20 / tiers) + Math.ceil(next40 / tiers);
    const wouldExceedSlots = accepted.length + 1 > totalCapacitySlots || reqHomogeneousStacks > totalGroundSlots;
    const wouldExceedTeu = acceptedTeu + it.teu > capacityTeu;

    if (queueTriggered || wouldExceedSlots || wouldExceedTeu) {
      queueTriggered = true;
      if (wouldExceedSlots) slotsHit = true;
      if (wouldExceedTeu) teuHit = true;

      const reasonParts: string[] = [];
      if (wouldExceedTeu) {
        reasonParts.push(`Kapasitas TEU penuh (${acceptedTeu}/${capacityTeu} TEU; butuh +${it.teu} TEU)`);
      }
      if (wouldExceedSlots) {
        reasonParts.push(
          reqHomogeneousStacks > totalGroundSlots && accepted.length + 1 <= totalCapacitySlots
            ? `Slot tumpukan homogen ${is40 ? '40ft' : '20ft'} penuh (ISO 668 melarang tumpuk silang 40ft/20ft)`
            : `Slot fisik penuh (${accepted.length}/${totalCapacitySlots} slot)`,
        );
      }
      if (reasonParts.length === 0) {
        reasonParts.push(`Antrean FIFO ketat di belakang kontainer yang tertahan (${acceptedTeu}/${capacityTeu} TEU)`);
      }

      const targetZone =
        it.cluster === 'FAST' ? 'Blok I (Cepat)' : it.cluster === 'MEDIUM' ? 'Blok L (Sedang)' : 'Blok P (Lambat)';

      overflowQueue.push({
        queuePosition: overflowQueue.length + 1,
        id: it.input.id,
        containerNumber: it.input.containerNumber,
        shippingLine: it.shippingLine,
        companyName: it.companyName,
        orderRef: it.orderRef,
        size: it.input.size,
        teu: it.teu,
        isoCode: it.input.isoCode,
        initialState: it.initialState,
        baplieAt: it.baplieAt,
        vesselAtbAt: it.vesselAtbAt,
        stackedAt: it.stackedAt,
        arrivalAt: it.fifoSortTimestamp,
        fifoSequence: fifoSeq,
        predictedDwellHours: Number(it.q50.toFixed(1)),
        cluster: it.cluster,
        targetZone,
        sourceYardBlock: it.input.sourceYardBlock ?? null,
        reason: reasonParts.join(' · '),
      });
      return;
    }

    accepted.push(it);
    acceptedTeu += it.teu;
    if (is40) accepted40 += 1;
    else accepted20 += 1;
  });

  // Helper: bangun indeks semua stack (bay, row) dengan kunci ukuran ISO 668 (20ft HANYA di atas 20ft, 40ft HANYA di atas 40ft)
  interface StackBucket {
    bay: number;
    row: number;
    zone: ZoneCluster;
    sizeFt: 20 | 40 | null;
    items: StackEntry[];
  }

  const buildEmptyStacks = (): StackBucket[] => {
    const out: StackBucket[] = [];
    for (let b = 1; b <= totalBays; b++) {
      const zone: ZoneCluster = b <= fastBayEnd ? 'FAST' : b <= mediumBayEnd ? 'MEDIUM' : 'SLOW';
      for (let r = 1; r <= rows; r++) {
        out.push({ bay: b, row: r, zone, sizeFt: null, items: [] });
      }
    }
    return out;
  };

  // Hitung sisa kontainer per ukuran dari indeks i..akhir agar tidak kehabisan stack kosong untuk ukuran satunya
  const rem20After = new Array<number>(accepted.length + 1).fill(0);
  const rem40After = new Array<number>(accepted.length + 1).fill(0);
  for (let i = accepted.length - 1; i >= 0; i--) {
    const is40 = accepted[i].input.size >= 40;
    rem20After[i] = rem20After[i + 1] + (is40 ? 0 : 1);
    rem40After[i] = rem40After[i + 1] + (is40 ? 1 : 0);
  }

  const canOpenEmptyFor = (stacks: StackBucket[], itemSize: 20 | 40, nextIdx: number): boolean => {
    const otherSize: 20 | 40 = itemSize === 40 ? 20 : 40;
    const otherRemaining = otherSize === 40 ? rem40After[nextIdx] : rem20After[nextIdx];
    let otherOpenCapacity = 0;
    let emptyStacks = 0;
    for (const s of stacks) {
      if (s.sizeFt === null) emptyStacks++;
      else if (s.sizeFt === otherSize) otherOpenCapacity += tiers - s.items.length;
    }
    const otherDeficit = Math.max(0, otherRemaining - otherOpenCapacity);
    const reserveEmptyForOther = Math.ceil(otherDeficit / tiers);
    return emptyStacks - 1 >= reserveEmptyForOther;
  };

  // 1. SEBELUM: Manual Blind FIFO (urutan timestamp kedatangan, ISO 668 homogen 20ft/40ft, tanpa estimasi dwell)
  const manualPos = new Map<string, { blockId: string; zoneLabel: string; bay: number; row: number; tier: number }>();
  {
    const stacks = buildEmptyStacks();
    const activeCount = Math.min(stacks.length, Math.max(rows * 3, Math.ceil(accepted.length / 3) + 2));
    let cursor = 0;
    for (let idx = 0; idx < accepted.length; idx++) {
      const it = accepted[idx];
      const itemSize: 20 | 40 = it.input.size >= 40 ? 40 : 20;
      const allowEmpty = canOpenEmptyFor(stacks, itemSize, idx + 1);

      let chosen: StackBucket | null = null;
      let minHeight = tiers + 1;
      for (let step = 0; step < activeCount; step++) {
        const cand = stacks[(cursor + step) % activeCount];
        if (cand.items.length >= tiers) continue;
        if (cand.sizeFt !== null && cand.sizeFt !== itemSize) continue;
        if (cand.sizeFt === null && !allowEmpty) continue;
        if (cand.items.length < minHeight) {
          minHeight = cand.items.length;
          chosen = cand;
        }
      }
      if (!chosen) {
        // Fallback 1: stack sesama ukuran yang masih terbuka di seluruh yard
        chosen = stacks.find((s) => s.sizeFt === itemSize && s.items.length < tiers) ?? null;
      }
      if (!chosen) {
        // Fallback 2: stack kosong mana pun di seluruh yard
        chosen = stacks.find((s) => s.sizeFt === null) ?? null;
      }
      if (!chosen) break;
      chosen.sizeFt = itemSize;
      const tier = chosen.items.length + 1;
      chosen.items.push({ id: it.input.id, estExitHours: it.arrivalOffsetHours + it.q50, tier });
      const blk = blockForBay(chosen.bay, fastBayEnd, mediumBayEnd);
      manualPos.set(it.input.id, { ...blk, bay: chosen.bay, row: chosen.row, tier });
      cursor = (cursor + 1) % activeCount;
    }
  }

  // 2 & 3. ONLINE SEQUENTIAL LIFO + SOFT ZONING + ISO 668 SIZE-SAFE STACKING
  const runOnlineZonedLifo = (
    zoneFn: (x: InternalItem) => ZoneCluster,
    dwellFn: (x: InternalItem) => number,
  ): {
    positions: Map<string, { blockId: string; zoneLabel: string; bay: number; row: number; tier: number }>;
    spilloverCount: number;
    stacks20ft: number;
    stacks40ft: number;
  } => {
    const stacks = buildEmptyStacks();
    const byZone: Record<ZoneCluster, StackBucket[]> = {
      FAST: stacks.filter((s) => s.zone === 'FAST'),
      MEDIUM: stacks.filter((s) => s.zone === 'MEDIUM'),
      SLOW: stacks.filter((s) => s.zone === 'SLOW'),
    };
    const spilloverOrder: Record<ZoneCluster, ZoneCluster[]> = {
      FAST: ['FAST', 'MEDIUM', 'SLOW'],
      MEDIUM: ['MEDIUM', 'FAST', 'SLOW'],
      SLOW: ['SLOW', 'MEDIUM', 'FAST'],
    };

    const positions = new Map<string, { blockId: string; zoneLabel: string; bay: number; row: number; tier: number }>();
    let spilloverCount = 0;

    for (let idx = 0; idx < accepted.length; idx++) {
      const it = accepted[idx];
      const itemSize: 20 | 40 = it.input.size >= 40 ? 40 : 20;
      const prefZone = zoneFn(it);
      const myExitH = it.arrivalOffsetHours + dwellFn(it);
      const allowEmpty = canOpenEmptyFor(stacks, itemSize, idx + 1);

      const pickCandidates = (allowEmptyFlag: boolean) => {
        for (const z of spilloverOrder[prefZone]) {
          const open = byZone[z].filter(
            (s) =>
              s.items.length < tiers &&
              (s.sizeFt === itemSize || (s.sizeFt === null && allowEmptyFlag)),
          );
          if (open.length > 0) return { open, usedZone: z };
        }
        return { open: [] as StackBucket[], usedZone: prefZone };
      };

      let picked = pickCandidates(allowEmpty);
      if (picked.open.length === 0 && !allowEmpty) {
        picked = pickCandidates(true);
      }
      const candidates = picked.open;
      if (candidates.length === 0) break;
      if (picked.usedZone !== prefZone) spilloverCount += 1;

      // Pilih stack homogen terbaik (ISO 668: 20ft di atas 20ft, 40ft di atas 40ft):
      // (A) Clean non-empty stack sesama ukuran dengan slack terkecil
      // (B) Empty stack (bila masih aman dari reservasi ukuran lain)
      // (C) Fallback: stack sesama ukuran dengan pelanggaran paling sedikit
      let bestCleanNonEmpty: StackBucket | null = null;
      let bestCleanSlack = Infinity;
      let firstEmpty: StackBucket | null = null;
      let bestFallback: StackBucket | null = null;
      let bestFallbackViol = Infinity;
      let bestFallbackHeight = Infinity;

      for (const s of candidates) {
        if (s.items.length === 0) {
          if (!firstEmpty) firstEmpty = s;
          continue;
        }
        let violations = 0;
        let minBelowExit = Infinity;
        for (const below of s.items) {
          if (below.estExitHours < myExitH - 0.5) violations += 1;
          if (below.estExitHours < minBelowExit) minBelowExit = below.estExitHours;
        }
        if (violations === 0) {
          const slack = minBelowExit - myExitH;
          if (slack < bestCleanSlack) {
            bestCleanSlack = slack;
            bestCleanNonEmpty = s;
          }
        } else if (
          violations < bestFallbackViol ||
          (violations === bestFallbackViol && s.items.length < bestFallbackHeight)
        ) {
          bestFallbackViol = violations;
          bestFallbackHeight = s.items.length;
          bestFallback = s;
        }
      }

      const chosen = bestCleanNonEmpty ?? firstEmpty ?? bestFallback ?? candidates[0];
      chosen.sizeFt = itemSize;
      const tier = chosen.items.length + 1;
      chosen.items.push({ id: it.input.id, estExitHours: myExitH, tier });
      const blk = blockForBay(chosen.bay, fastBayEnd, mediumBayEnd);
      positions.set(it.input.id, { ...blk, bay: chosen.bay, row: chosen.row, tier });
    }

    return {
      positions,
      spilloverCount,
      stacks20ft: stacks.filter((s) => s.sizeFt === 20).length,
      stacks40ft: stacks.filter((s) => s.sizeFt === 40).length,
    };
  };

  const xgbRes = runOnlineZonedLifo(
    (x) => x.xgbCluster,
    (x) => x.xgb ?? x.q50,
  );
  const dockRes = runOnlineZonedLifo(
    (x) => x.cluster,
    (x) => x.q50,
  );

  // Audit keselamatan struktural ISO 668 pada seluruh 3 strategi (verifikasi 0 tumpukan campur 40ft/20ft)
  const countMixedSizeViolations = (
    positions: Map<string, { bay: number; row: number; tier: number }>,
  ): number => {
    const stackSizes = new Map<string, Set<number>>();
    for (const [id, pos] of positions) {
      const it = byId.get(id);
      if (!it) continue;
      const key = `${pos.bay}:${pos.row}`;
      const set = stackSizes.get(key) ?? new Set<number>();
      set.add(it.input.size >= 40 ? 40 : 20);
      stackSizes.set(key, set);
    }
    let bad = 0;
    for (const set of stackSizes.values()) {
      if (set.size > 1) bad += 1;
    }
    return bad;
  };
  const mixedSizeViolations =
    countMixedSizeViolations(manualPos) +
    countMixedSizeViolations(xgbRes.positions) +
    countMixedSizeViolations(dockRes.positions);

  const manualEval = computeBlockingForStacks(manualPos, byId, hasGroundTruth);
  const xgbEval = computeBlockingForStacks(xgbRes.positions, byId, hasGroundTruth);
  const dockEval = computeBlockingForStacks(dockRes.positions, byId, hasGroundTruth);

  const queueMap = new Map(overflowQueue.map((q) => [q.id, q]));

  const containerDiffs: ContainerPlanDiff[] = normalized.map((it, idx) => {
    const qEntry = queueMap.get(it.input.id);
    const mSlot = manualEval.get(it.input.id) ?? null;
    const xSlot = xgbEval.get(it.input.id) ?? null;
    const dSlot = dockEval.get(it.input.id) ?? null;

    const movedPosition =
      mSlot != null &&
      dSlot != null &&
      (mSlot.bay !== dSlot.bay || mSlot.row !== dSlot.row || mSlot.tier !== dSlot.tier || mSlot.blockId !== dSlot.blockId);
    const slotDiffLgbVsXgb =
      xSlot != null &&
      dSlot != null &&
      (xSlot.bay !== dSlot.bay || xSlot.row !== dSlot.row || xSlot.tier !== dSlot.tier || xSlot.blockId !== dSlot.blockId);
    const lgbMinusXgb = it.xgb != null ? Number((it.q50 - it.xgb).toFixed(1)) : null;
    const lgbAbsErr = it.actual != null ? Number(Math.abs(it.actual - it.q50).toFixed(1)) : null;
    const xgbAbsErr = it.actual != null && it.xgb != null ? Number(Math.abs(it.actual - it.xgb).toFixed(1)) : null;

    return {
      id: it.input.id,
      containerNumber: it.input.containerNumber,
      shippingLine: it.shippingLine,
      companyName: it.companyName,
      orderRef: it.orderRef,
      isoCode: it.input.isoCode,
      size: it.input.size,
      teu: it.teu,
      weightTon: it.input.weightTon,
      ctrType: it.input.ctrType,
      jobDelDoctype: it.input.jobDelDoctype,
      leadBaplieAtbHours: it.input.leadBaplieAtbHours,
      status: qEntry ? 'QUEUED' : it.initialState === 'IN_YARD' ? 'STACKED' : it.input.status,
      initialState: it.initialState,
      sourceYardBlock: it.input.sourceYardBlock ?? null,
      baplieAt: it.baplieAt,
      vesselAtbAt: it.vesselAtbAt,
      dischargedAt: it.dischargedAt,
      stackedAt: it.stackedAt,
      fifoSequence: idx + 1,
      fifoSortTimestamp: it.fifoSortTimestamp,
      queued: qEntry != null,
      queuePosition: qEntry?.queuePosition ?? null,
      queueReason: qEntry?.reason ?? null,
      predictedDwellHours: Number(it.q50.toFixed(1)),
      predictedP25Hours: Number(it.q25.toFixed(1)),
      predictedP75Hours: Number(it.q75.toFixed(1)),
      predictedP90Hours: Number(it.q90.toFixed(1)),
      ciLowHours: Number(it.ciLow.toFixed(1)),
      ciHighHours: Number(it.ciHigh.toFixed(1)),
      xgbPredictedDwellHours: it.xgb != null ? Number(it.xgb.toFixed(1)) : null,
      actualDwellHours: it.actual != null ? Number(it.actual.toFixed(1)) : null,
      actualExitAt: it.actualExitAt,
      lgbMinusXgbHours: lgbMinusXgb,
      lgbAbsErrorHours: lgbAbsErr,
      xgbAbsErrorHours: xgbAbsErr,
      cluster: it.cluster,
      xgbCluster: it.xgbCluster,
      zoneDisagreement: it.cluster !== it.xgbCluster,
      slotDiffLgbVsXgb,
      kprotoCluster: it.kprotoCluster,
      kprotoZone: it.kprotoZone,
      riskLevel: it.risk,
      manualSlot: mSlot,
      xgbSlot: xSlot,
      dockSenseSlot: dSlot,
      movesSaved: mSlot && dSlot ? mSlot.rehandlingMoves - dSlot.rehandlingMoves : 0,
      movedPosition,
    };
  });

  // Agregat per perusahaan / customer
  const byCompany = new Map<string, ContainerPlanDiff[]>();
  for (const c of containerDiffs) {
    byCompany.set(c.shippingLine, [...(byCompany.get(c.shippingLine) ?? []), c]);
  }

  const companyBreakdown: CompanyOrderBreakdown[] = [...byCompany.entries()]
    .map(([shippingLine, list]) => {
      const sortedByPickup = [...list].sort((a, b) => a.predictedDwellHours - b.predictedDwellHours);
      const manualMoves = list.reduce((s, x) => s + (x.manualSlot?.rehandlingMoves ?? 0), 0);
      const dockMoves = list.reduce((s, x) => s + (x.dockSenseSlot?.rehandlingMoves ?? 0), 0);
      const movesSaved = manualMoves - dockMoves;
      const dwells = list.map((x) => x.predictedDwellHours);
      const zones = { FAST: 0, MEDIUM: 0, SLOW: 0 };
      for (const x of list) zones[x.cluster]++;
      return {
        shippingLine,
        companyName: list[0].companyName,
        orderRef: list[0].orderRef,
        containerCount: list.length,
        placedCount: list.filter((x) => !x.queued).length,
        queuedCount: list.filter((x) => x.queued).length,
        teu: list.reduce((s, x) => s + x.teu, 0),
        size20Count: list.filter((x) => x.size < 40).length,
        size40Count: list.filter((x) => x.size >= 40).length,
        avgDwellHours: Number((dwells.reduce((a, b) => a + b, 0) / list.length).toFixed(1)),
        minDwellHours: Math.min(...dwells),
        maxDwellHours: Math.max(...dwells),
        manualRehandlingMoves: manualMoves,
        dockSenseRehandlingMoves: dockMoves,
        movesSaved,
        savedMinutes: Number((movesSaved * MINUTES_PER_REHANDLING_MOVE).toFixed(1)),
        manualBlockedCount: list.filter((x) => (x.manualSlot?.rehandlingMoves ?? 0) > 0).length,
        dockSenseBlockedCount: list.filter((x) => (x.dockSenseSlot?.rehandlingMoves ?? 0) > 0).length,
        zones,
        containerIds: sortedByPickup.map((x) => x.id),
        containerNumbers: sortedByPickup.map((x) => x.containerNumber),
      };
    })
    .sort((a, b) => b.manualRehandlingMoves - a.manualRehandlingMoves || b.containerCount - a.containerCount);

  const placedDiffs = containerDiffs.filter((x) => !x.queued);
  const manualRehandlingMoves = placedDiffs.reduce((s, x) => s + (x.manualSlot?.rehandlingMoves ?? 0), 0);
  const xgbRehandlingMoves = placedDiffs.reduce((s, x) => s + (x.xgbSlot?.rehandlingMoves ?? 0), 0);
  const dockSenseRehandlingMoves = placedDiffs.reduce((s, x) => s + (x.dockSenseSlot?.rehandlingMoves ?? 0), 0);
  const movesSaved = manualRehandlingMoves - dockSenseRehandlingMoves;
  const rehandlingReductionPct =
    manualRehandlingMoves > 0 ? Number(((movesSaved / manualRehandlingMoves) * 100).toFixed(1)) : 0;

  const absPredDiffs = containerDiffs.map((x) => (x.lgbMinusXgbHours != null ? Math.abs(x.lgbMinusXgbHours) : 0));
  const meanAbsPredictionDiffHours = Number(
    (absPredDiffs.reduce((a, b) => a + b, 0) / Math.max(1, absPredDiffs.length)).toFixed(1),
  );
  const maxAbsPredictionDiffHours = Number(Math.max(0, ...absPredDiffs).toFixed(1));
  const topDivergentContainerIds = [...containerDiffs]
    .sort((a, b) => Math.abs(b.lgbMinusXgbHours ?? 0) - Math.abs(a.lgbMinusXgbHours ?? 0))
    .slice(0, 6)
    .map((x) => x.id);

  const actualVals = hasGroundTruth ? containerDiffs.map((x) => x.actualDwellHours!) : [];
  const lgbVals = containerDiffs.map((x) => x.predictedDwellHours);
  const xgbVals = containerDiffs.map((x) => x.xgbPredictedDwellHours ?? x.predictedDwellHours);

  const manualActMoves = hasGroundTruth
    ? placedDiffs.reduce((s, x) => s + (x.manualSlot?.actualRehandlingMoves ?? 0), 0)
    : null;
  const xgbActMoves = hasGroundTruth
    ? placedDiffs.reduce((s, x) => s + (x.xgbSlot?.actualRehandlingMoves ?? 0), 0)
    : null;
  const lgbActMoves = hasGroundTruth
    ? placedDiffs.reduce((s, x) => s + (x.dockSenseSlot?.actualRehandlingMoves ?? 0), 0)
    : null;

  const fastListCount = containerDiffs.filter((x) => x.cluster === 'FAST').length;
  const medListCount = containerDiffs.filter((x) => x.cluster === 'MEDIUM').length;
  const slowListCount = containerDiffs.filter((x) => x.cluster === 'SLOW').length;
  const xgbFastCount = containerDiffs.filter((x) => x.xgbCluster === 'FAST').length;
  const xgbMedCount = containerDiffs.filter((x) => x.xgbCluster === 'MEDIUM').length;
  const xgbSlowCount = containerDiffs.filter((x) => x.xgbCluster === 'SLOW').length;

  const algorithmComparison: AlgorithmComparison = {
    hasGroundTruth,
    lightgbm: {
      modelLabel: 'LightGBM Quantile + K-Prototypes (Model Utama)',
      avgDwellHours: Number((lgbVals.reduce((a, b) => a + b, 0) / Math.max(1, n)).toFixed(1)),
      zones: { FAST: fastListCount, MEDIUM: medListCount, SLOW: slowListCount },
      plannedRehandlingMoves: dockSenseRehandlingMoves,
      plannedBlockedContainers: placedDiffs.filter((x) => (x.dockSenseSlot?.rehandlingMoves ?? 0) > 0).length,
      plannedExtraMinutes: Number((dockSenseRehandlingMoves * MINUTES_PER_REHANDLING_MOVE).toFixed(1)),
      actualRehandlingMoves: lgbActMoves,
      actualBlockedContainers: hasGroundTruth
        ? placedDiffs.filter((x) => (x.dockSenseSlot?.actualRehandlingMoves ?? 0) > 0).length
        : null,
      actualExtraMinutes: lgbActMoves != null ? Number((lgbActMoves * MINUTES_PER_REHANDLING_MOVE).toFixed(1)) : null,
      batchMaeHours: hasGroundTruth
        ? Number((containerDiffs.reduce((s, x) => s + (x.lgbAbsErrorHours ?? 0), 0) / n).toFixed(2))
        : null,
      batchSpearmanRho: hasGroundTruth ? computeSpearmanRho(actualVals, lgbVals) : null,
      zoneSpilloverCount: dockRes.spilloverCount,
      supportsQuantileInterval: true,
    },
    xgboost: {
      modelLabel: 'XGBoost Regressor + Ambang Statis (Pembanding)',
      avgDwellHours: Number((xgbVals.reduce((a, b) => a + b, 0) / Math.max(1, n)).toFixed(1)),
      zones: { FAST: xgbFastCount, MEDIUM: xgbMedCount, SLOW: xgbSlowCount },
      plannedRehandlingMoves: xgbRehandlingMoves,
      plannedBlockedContainers: placedDiffs.filter((x) => (x.xgbSlot?.rehandlingMoves ?? 0) > 0).length,
      plannedExtraMinutes: Number((xgbRehandlingMoves * MINUTES_PER_REHANDLING_MOVE).toFixed(1)),
      actualRehandlingMoves: xgbActMoves,
      actualBlockedContainers: hasGroundTruth
        ? placedDiffs.filter((x) => (x.xgbSlot?.actualRehandlingMoves ?? 0) > 0).length
        : null,
      actualExtraMinutes: xgbActMoves != null ? Number((xgbActMoves * MINUTES_PER_REHANDLING_MOVE).toFixed(1)) : null,
      batchMaeHours: hasGroundTruth
        ? Number((containerDiffs.reduce((s, x) => s + (x.xgbAbsErrorHours ?? 0), 0) / n).toFixed(2))
        : null,
      batchSpearmanRho: hasGroundTruth ? computeSpearmanRho(actualVals, xgbVals) : null,
      zoneSpilloverCount: xgbRes.spilloverCount,
      supportsQuantileInterval: false,
    },
    manualActualRehandlingMoves: manualActMoves,
    manualActualBlockedContainers: hasGroundTruth
      ? placedDiffs.filter((x) => (x.manualSlot?.actualRehandlingMoves ?? 0) > 0).length
      : null,
    manualActualExtraMinutes:
      manualActMoves != null ? Number((manualActMoves * MINUTES_PER_REHANDLING_MOVE).toFixed(1)) : null,
    meanAbsPredictionDiffHours,
    maxAbsPredictionDiffHours,
    zoneDisagreementCount: containerDiffs.filter((x) => x.zoneDisagreement).length,
    slotDisagreementCount: placedDiffs.filter((x) => x.slotDiffLgbVsXgb).length,
    topDivergentContainerIds,
  };

  // Hitung laporan EWS simulasi (fisik + permintaan + proyeksi H jam jujur dari gelombang masuk/antrean)
  const baselineItems = normalized.filter((x) => x.initialState === 'IN_YARD');
  const arrivingItems = normalized.filter((x) => x.initialState === 'ARRIVING');
  const waitingWaveItems = normalized.filter((x) => x.initialState === 'WAITING_DISCHARGE');
  const baselineTeu = baselineItems.reduce((s, x) => s + x.teu, 0);
  const waitingWaveTeu = waitingWaveItems.reduce((s, x) => s + x.teu, 0);
  const queuedTeu = overflowQueue.reduce((s, x) => s + x.teu, 0);

  // Untuk proyeksi H jam: kontainer yang sudah di yard (baseline atau terpasang) dikurangi expected departures,
  // ditambah gelombang masuk (WAITING_DISCHARGE / overflow queue)
  const physicalBaseForProj = baselineItems.length > 0 ? baselineItems : accepted;
  const baseTeuForProj = baselineItems.length > 0 ? baselineTeu : acceptedTeu;
  const expectedDeparturesTeu = Number(
    physicalBaseForProj
      .reduce((s, x) => s + x.teu * exitProbability(x.q25, x.q50, x.q90, horizonHours), 0)
      .toFixed(2),
  );
  const incomingWavePool =
    baselineItems.length > 0
      ? [...arrivingItems, ...waitingWaveItems]
      : [...overflowQueue.map((q) => byId.get(q.id)!).filter(Boolean), ...waitingWaveItems.filter((w) => !queueMap.has(w.input.id))];
  const incomingWaveTeu = Number(
    incomingWavePool
      .reduce((s, x) => s + x.teu * (1 - exitProbability(x.q25, x.q50, x.q90, horizonHours)), 0)
      .toFixed(2),
  );
  const projectedTeu = Number((Math.max(0, baseTeuForProj - expectedDeparturesTeu) + incomingWaveTeu).toFixed(2));

  const slotRatio = totalCapacitySlots > 0 ? accepted.length / totalCapacitySlots : 0;
  const teuRatio = capacityTeu > 0 ? acceptedTeu / capacityTeu : 0;
  const physicalRatio = Number(Math.max(slotRatio, teuRatio).toFixed(4));
  const demandRatio = Number(
    Math.max(
      totalCapacitySlots > 0 ? n / totalCapacitySlots : 0,
      capacityTeu > 0 ? totalTeu / capacityTeu : 0,
    ).toFixed(4),
  );
  const baseRatioForProj = capacityTeu > 0 ? baseTeuForProj / capacityTeu : 0;
  const projectedRatio = capacityTeu > 0 ? Number((projectedTeu / capacityTeu).toFixed(4)) : 0;
  const rising = projectedRatio > baseRatioForProj + 0.001;

  let ewsStatus: SimEwsStatus = 'NORMAL';
  if (overflowQueue.length > 0 || demandRatio > 1.0) ewsStatus = 'OVERFLOW';
  else if (physicalRatio >= criticalRatio) ewsStatus = 'CRITICAL';
  else if (physicalRatio >= warningRatio) ewsStatus = 'WARNING';

  const bindingConstraint: SimulationEwsReport['bindingConstraint'] =
    slotsHit && teuHit ? 'BOTH' : teuHit ? 'TEU' : slotsHit ? 'SLOTS' : 'NONE';

  const ewsMessage =
    ewsStatus === 'OVERFLOW'
      ? `OVERFLOW: permintaan ${(demandRatio * 100).toFixed(1)}% (${totalTeu}/${capacityTeu} TEU) melampaui kapasitas! ${overflowQueue.length} kontainer (${queuedTeu} TEU) dialihkan ke Daftar Antrean Overflow.`
      : ewsStatus === 'CRITICAL'
        ? `KRITIS: okupansi mencapai ${(physicalRatio * 100).toFixed(1)}% (${acceptedTeu}/${capacityTeu} TEU, ambang kritis ${(criticalRatio * 100).toFixed(0)}%). Segera siapkan blok penyangga.`
        : ewsStatus === 'WARNING'
          ? `WASPADA: okupansi mencapai ${(physicalRatio * 100).toFixed(1)}% (${acceptedTeu}/${capacityTeu} TEU, melewati ambang ${(warningRatio * 100).toFixed(0)}%).`
          : `AMAN: okupansi ${(physicalRatio * 100).toFixed(1)}% (${acceptedTeu}/${capacityTeu} TEU), seluruh ${accepted.length} kontainer tertampung tanpa antrean.`;

  const ews: SimulationEwsReport = {
    status: ewsStatus,
    warningThresholdRatio: warningRatio,
    criticalThresholdRatio: criticalRatio,
    horizonHours,
    physicalSlots: accepted.length,
    maxSlots: totalCapacitySlots,
    physicalTeu: acceptedTeu,
    demandTeu: totalTeu,
    capacityTeu,
    baselineCount: baselineItems.length,
    baselineTeu,
    arrivingCount: arrivingItems.length,
    waitingWaveCount: waitingWaveItems.length,
    waitingWaveTeu,
    placedCount: accepted.length,
    placedTeu: acceptedTeu,
    queuedCount: overflowQueue.length,
    queuedTeu,
    physicalRatio,
    demandRatio,
    expectedDeparturesTeu,
    incomingWaveTeu,
    projectedTeu,
    projectedRatio,
    rising,
    bindingConstraint,
    message: ewsMessage,
  };

  // Ringkasan per zona/blok (untuk Block Selector Strip pada 3D skala besar)
  const zoneSpecs: Array<{ blockId: string; zoneLabel: string; bays: number }> = [
    { blockId: 'I', zoneLabel: 'Blok I · Zona Cepat', bays: fastBayEnd },
    { blockId: 'L', zoneLabel: 'Blok L · Zona Sedang', bays: mediumBayEnd - fastBayEnd },
    { blockId: 'P', zoneLabel: 'Blok P · Zona Lambat', bays: totalBays - mediumBayEnd },
  ];

  const blockBreakdown: SimulationBlockSummary[] = zoneSpecs.map((z) => {
    const capSlots = z.bays * rows * tiers;
    const capTeuZone = Math.max(1, Math.round((capSlots / Math.max(1, totalCapacitySlots)) * capacityTeu));
    const placedInZone = placedDiffs.filter((c) => c.dockSenseSlot?.blockId === z.blockId);
    const placedTeuZ = placedInZone.reduce((s, c) => s + c.teu, 0);
    const queuedInZone = overflowQueue.filter((q) => q.targetZone.includes(`Blok ${z.blockId}`)).length;
    const occRatio = Math.max(placedInZone.length / Math.max(1, capSlots), placedTeuZ / capTeuZone);
    const st: SimEwsStatus =
      queuedInZone > 0 || occRatio > 1.0
        ? 'OVERFLOW'
        : occRatio >= criticalRatio
          ? 'CRITICAL'
          : occRatio >= warningRatio
            ? 'WARNING'
            : 'NORMAL';
    return {
      blockId: z.blockId,
      zoneLabel: z.zoneLabel,
      placedCount: placedInZone.length,
      placedTeu: placedTeuZ,
      baselineCount: placedInZone.filter((c) => c.initialState === 'IN_YARD').length,
      queuedCount: queuedInZone,
      capacitySlots: capSlots,
      capacityTeu: capTeuZone,
      occupancyPct: Number((occRatio * 100).toFixed(1)),
      status: st,
    };
  });

  return {
    fifoBasis,
    capacityPreset,
    placementMode: 'online_sequential',
    safetyCheck: {
      iso668Compliant: mixedSizeViolations === 0,
      mixedSizeViolations,
      ruleLabel: 'Standar ISO 668: tumpukan vertikal homogen (20ft hanya di atas 20ft, 40ft hanya di atas 40ft)',
      stacks20ft: dockRes.stacks20ft,
      stacks40ft: dockRes.stacks40ft,
    },
    grid: {
      bays: totalBays,
      rows,
      tiers,
      fastBayEnd,
      mediumBayEnd,
      totalGroundSlots,
      totalCapacitySlots,
      capacityTeu,
      peakUtilizationPct: Number((physicalRatio * 100).toFixed(1)),
      demandUtilizationPct: Number((demandRatio * 100).toFixed(1)),
    },
    ews,
    overflowQueue,
    blockBreakdown,
    summary: {
      totalContainers: n,
      placedContainers: accepted.length,
      queuedContainers: overflowQueue.length,
      baselineContainers: baselineItems.length,
      waitingWaveContainers: waitingWaveItems.length,
      totalTeu,
      placedTeu: acceptedTeu,
      queuedTeu,
      companyCount: companyBreakdown.length,
      manualRehandlingMoves,
      xgbRehandlingMoves,
      dockSenseRehandlingMoves,
      movesSaved,
      rehandlingReductionPct,
      manualBlockedContainers: placedDiffs.filter((x) => (x.manualSlot?.rehandlingMoves ?? 0) > 0).length,
      xgbBlockedContainers: placedDiffs.filter((x) => (x.xgbSlot?.rehandlingMoves ?? 0) > 0).length,
      dockSenseBlockedContainers: placedDiffs.filter((x) => (x.dockSenseSlot?.rehandlingMoves ?? 0) > 0).length,
      manualExtraMinutes: Number((manualRehandlingMoves * MINUTES_PER_REHANDLING_MOVE).toFixed(1)),
      xgbExtraMinutes: Number((xgbRehandlingMoves * MINUTES_PER_REHANDLING_MOVE).toFixed(1)),
      dockSenseExtraMinutes: Number((dockSenseRehandlingMoves * MINUTES_PER_REHANDLING_MOVE).toFixed(1)),
      savedMinutes: Number((movesSaved * MINUTES_PER_REHANDLING_MOVE).toFixed(1)),
      avgDwellHours: Number(
        (containerDiffs.reduce((s, x) => s + x.predictedDwellHours, 0) / Math.max(1, n)).toFixed(1),
      ),
      zones: { FAST: fastListCount, MEDIUM: medListCount, SLOW: slowListCount },
    },
    algorithmComparison,
    companyBreakdown,
    containers: containerDiffs,
  };
}
