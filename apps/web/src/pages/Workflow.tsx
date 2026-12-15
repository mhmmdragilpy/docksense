import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Building2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FileSpreadsheet,
  GitCompare,
  Layers,
  MapPin,
  Package,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import {
  api,
  downloadCsv,
  ingestManifest,
  parseManifestText,
  resolveCompanyName,
  type BatchPlanComparison,
  type CapacityPresetMode,
  type CompanyOrderBreakdown,
  type ContainerPlanDiff,
  type FifoBasis,
  type ManifestItem,
  type SimulationOptions,
  type SimulationPresetMeta,
} from '../lib/api';
import { useSimulationPresets } from '../lib/hooks';
import { day, fmt1, fmtDateTime, pct } from '../lib/format';
import { Badge, Button, Card, CLUSTER_BADGE, EmptyState, ErrorState, FIELD_CLASS, Loading, ThresholdMeter } from '../components/ui';
import { OverflowQueueCard } from '../components/OverflowQueueCard';
import type { WorkflowDemoSignal } from '../App';
import type { CompareColorMode, CompareViewMode } from '../components/three/BatchCompareYard3D';

const BatchCompareYard3D = lazy(() =>
  import('../components/three/BatchCompareYard3D').then((m) => ({ default: m.BatchCompareYard3D })),
);

const SAMPLE_CSV_COLUMNS = [
  { key: 'id', label: 'id' },
  { key: 'containerNumber', label: 'containerNumber' },
  { key: 'shippingLine', label: 'shippingLine' },
  { key: 'orderRef', label: 'orderRef' },
  { key: 'isoCode', label: 'isoCode' },
  { key: 'size', label: 'size' },
  { key: 'weightTon', label: 'weightTon' },
  { key: 'ctrType', label: 'ctrType' },
  { key: 'jobDelDoctype', label: 'jobDelDoctype' },
  { key: 'leadBaplieAtbHours', label: 'leadBaplieAtbHours' },
  { key: 'baplieAt', label: 'baplieAt' },
  { key: 'vesselAtbAt', label: 'vesselAtbAt' },
  { key: 'stackedAt', label: 'stackedAt' },
  { key: 'initialState', label: 'initialState' },
  { key: 'status', label: 'status' },
];

const TABLE_PAGE_SIZE = 30;

function shortTs(ts?: string | null): string {
  if (!ts) return '–';
  return ts.replace('T', ' ').slice(5, 16);
}

function stateBadge(state?: string) {
  if (state === 'IN_YARD') return <Badge tone="neutral">Di Yard</Badge>;
  if (state === 'WAITING_DISCHARGE') return <Badge tone="warn">Menunggu</Badge>;
  return <Badge tone="accent">Tiba Baru</Badge>;
}

export function Workflow({
  onOpenYard,
  demoSignal,
}: {
  onOpenYard: (shippingLine: string | null) => void;
  demoSignal?: WorkflowDemoSignal | null;
}) {
  const qc = useQueryClient();
  const presetsQ = useSimulationPresets();
  const stageRef = useRef<HTMLDivElement>(null);
  const queueRef = useRef<HTMLDivElement>(null);
  const handledDemoNonceRef = useRef<number>(0);
  const defaultLoadedRef = useRef<boolean>(false);
  const [planStartEmpty, setPlanStartEmpty] = useState(false);

  const [activePresetId, setActivePresetId] = useState<string>('quick_50');
  const [activePresetMeta, setActivePresetMeta] = useState<SimulationPresetMeta | null>(null);
  const [manifest, setManifest] = useState<ManifestItem[]>([]);
  const [manifestSource, setManifestSource] = useState<string>('');
  const [manifestSearch, setManifestSearch] = useState('');
  const [manifestPage, setManifestPage] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Panel ringkas vs lanjutan
  const [capacityMode, setCapacityMode] = useState<CapacityPresetMode>('safe');
  const [customCapacityTeu, setCustomCapacityTeu] = useState<string>('');
  const [fifoBasis, setFifoBasis] = useState<FifoBasis>('ts_stack');
  const [includeBaseline, setIncludeBaseline] = useState(true);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [manifestOpen, setManifestOpen] = useState(false);
  const [detailTableOpen, setDetailTableOpen] = useState(false);

  const [plan, setPlan] = useState<BatchPlanComparison | null>(null);
  const [mlLatencyMs, setMlLatencyMs] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<CompareViewMode>('before');
  const [colorMode, setColorMode] = useState<CompareColorMode>('company');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [trackedCompany, setTrackedCompany] = useState<string | null>(null);
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [diffSearch, setDiffSearch] = useState('');
  const [diffPage, setDiffPage] = useState(0);
  const [deployBanner, setDeployBanner] = useState<string | null>(null);

  const buildOptions = (
    override?: Partial<{
      capacityMode: CapacityPresetMode;
      customTeu: string;
      fifoBasis: FifoBasis;
      includeBaseline: boolean;
      presetMeta: SimulationPresetMeta | null;
    }>,
  ): SimulationOptions => {
    const mode = override?.capacityMode ?? capacityMode;
    const customStr = override?.customTeu ?? customCapacityTeu;
    const basis = override?.fifoBasis ?? fifoBasis;
    const incBase = override?.includeBaseline ?? includeBaseline;
    const meta = override?.presetMeta !== undefined ? override.presetMeta : activePresetMeta;

    const opts: SimulationOptions = {
      capacityPreset: mode,
      fifoBasis: basis,
      includeBaseline: incBase,
      warningRatio: 0.75,
      criticalRatio: 0.85,
      horizonHours: 6,
    };

    if (mode === 'preset_default' && meta) {
      opts.bays = meta.defaultCapacity.bays;
      opts.rows = meta.defaultCapacity.rows;
      opts.tiers = meta.defaultCapacity.tiers;
      opts.capacityTeu = meta.defaultCapacity.capacityTeu;
    } else if (mode === 'custom') {
      const parsed = Number(customStr);
      if (Number.isFinite(parsed) && parsed >= 10) opts.capacityTeu = Math.round(parsed);
      else opts.capacityPreset = 'safe';
    }
    return opts;
  };

  const compareMut = useMutation({
    mutationFn: ({ items, options }: { items: ManifestItem[]; options: SimulationOptions; startEmpty?: boolean }) =>
      api.compareBatchPlan(items, options),
    onSuccess: (res, vars) => {
      setPlanStartEmpty(Boolean(vars.startEmpty));
      setPlan(res.data);
      setMlLatencyMs(res.mlLatencyMs);
      setTrackedCompany(null);
      setDiffPage(0);
      const placed = res.data.containers.filter((c) => !c.queued);
      const best = [...placed].sort(
        (a, b) =>
          b.movesSaved - a.movesSaved ||
          (b.manualSlot?.rehandlingMoves ?? 0) - (a.manualSlot?.rehandlingMoves ?? 0),
      )[0];
      setSelectedId(best?.id ?? res.data.containers[0]?.id ?? null);
    },
  });

  const loadPresetMut = useMutation({
    mutationFn: ({ id, capOverride, startEmpty }: { id: string; capOverride?: CapacityPresetMode; startEmpty?: boolean }) =>
      api.loadSimulationPreset(id).then((res) => ({ res, capOverride, startEmpty })),
    onSuccess: ({ res, capOverride, startEmpty }) => {
      setUploadError(null);
      setDeployBanner(null);
      setActivePresetId(res.preset.id);
      setActivePresetMeta(res.preset);
      setManifest(res.data);
      setManifestSource(`${res.preset.label} (${res.preset.dateWindow})`);
      setManifestSearch('');
      setManifestPage(0);
      setCustomCapacityTeu(String(res.preset.defaultCapacity.capacityTeu));
      const nextCapMode: CapacityPresetMode =
        capOverride ?? (res.preset.id === 'quick_50' ? 'safe' : 'preset_default');
      setCapacityMode(nextCapMode);
      setIncludeBaseline(true);
      compareMut.mutate({
        items: res.data,
        startEmpty: Boolean(startEmpty),
        options: buildOptions({
          capacityMode: nextCapMode,
          customTeu: String(res.preset.defaultCapacity.capacityTeu),
          includeBaseline: true,
          presetMeta: res.preset,
        }),
      });
    },
  });

  const deployMut = useMutation({
    mutationFn: ({ items }: { items: ManifestItem[] }) =>
      ingestManifest(
        items,
        plan
          ? {
              mode: 'sync_simulation_cap',
              scope: activePresetMeta?.scope,
              targetBlockId: activePresetMeta?.targetBlockId ?? undefined,
              capacityTeu: plan.ews.capacityTeu,
              resetExistingContainers: true,
              skipIdempotency: true,
              preserveWaitingWave: plan.ews.waitingWaveCount > 0 && plan.ews.queuedCount === 0,
            }
          : { mode: 'production_calibrated', skipIdempotency: true },
      ),
    onSuccess: (res) => {
      void qc.invalidateQueries();
      const rx = res.ews?.reactive?.created ?? 0;
      const px = res.ews?.projected?.created ?? 0;
      setDeployBanner(
        res.idempotent
          ? 'Manifes ini sudah tersimpan di yard produksi.'
          : `Tersimpan ${res.inserted} kontainer (${res.stacked ?? 0} tertumpuk, ${res.queued ?? res.unassigned} masuk Antrean Overflow) · EWS aktif: ${rx} reaktif, ${px} proyektif (${Math.round(res.mlLatencyMs)} ms).`,
      );
    },
  });

  useEffect(() => {
    if (demoSignal) {
      if (demoSignal.nonce === handledDemoNonceRef.current) return;
      handledDemoNonceRef.current = demoSignal.nonce;
      defaultLoadedRef.current = true;
      loadPresetMut.mutate({
        id: demoSignal.presetId,
        capOverride: demoSignal.capacityMode,
        startEmpty: demoSignal.startAtEmpty,
      });
      return;
    }
    if (!defaultLoadedRef.current && manifest.length === 0) {
      defaultLoadedRef.current = true;
      loadPresetMut.mutate({ id: 'quick_50' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoSignal?.nonce]);

  const rerunWith = (
    override: Partial<{
      capacityMode: CapacityPresetMode;
      customTeu: string;
      fifoBasis: FifoBasis;
      includeBaseline: boolean;
    }>,
  ) => {
    if (override.capacityMode !== undefined) setCapacityMode(override.capacityMode);
    if (override.customTeu !== undefined) setCustomCapacityTeu(override.customTeu);
    if (override.fifoBasis !== undefined) setFifoBasis(override.fifoBasis);
    if (override.includeBaseline !== undefined) setIncludeBaseline(override.includeBaseline);
    if (manifest.length === 0) return;
    setDeployBanner(null);
    compareMut.mutate({ items: manifest, options: buildOptions(override) });
  };

  const handleFileUpload = async (file: File | null) => {
    setUploadError(null);
    setDeployBanner(null);
    if (!file) return;
    try {
      const items = parseManifestText(file.name, await file.text());
      setActivePresetId('custom_upload');
      setActivePresetMeta(null);
      setManifest(items);
      setManifestSource(`Berkas unggahan: ${file.name}`);
      setManifestSearch('');
      setManifestPage(0);
      setPlan(null);
      compareMut.mutate({ items, options: buildOptions({ capacityMode: 'safe', presetMeta: null }) });
    } catch (err) {
      setUploadError((err as Error).message);
    }
  };

  const filteredManifest = useMemo(() => {
    const q = manifestSearch.trim().toUpperCase();
    const stateRank = (s?: string) => (s === 'IN_YARD' ? 0 : s === 'WAITING_DISCHARGE' ? 2 : 1);
    const keyOf = (it: ManifestItem) =>
      fifoBasis === 'ts_vessel_atb'
        ? it.vesselAtbAt ?? it.baplieAt ?? it.stackedAt ?? ''
        : it.stackedAt ?? it.dischargedAt ?? it.vesselAtbAt ?? it.baplieAt ?? '';

    return [...manifest]
      .sort((a, b) => stateRank(a.initialState) - stateRank(b.initialState) || keyOf(a).localeCompare(keyOf(b)))
      .filter((it) => {
        if (!q) return true;
        const code = (it.shippingLine ?? it.containerNumber.slice(0, 4)).trim().toUpperCase();
        return (
          it.containerNumber.toUpperCase().includes(q) ||
          code.includes(q) ||
          (it.orderRef ?? '').toUpperCase().includes(q)
        );
      });
  }, [manifest, manifestSearch, fifoBasis]);

  const manifestTotalPages = Math.max(1, Math.ceil(filteredManifest.length / TABLE_PAGE_SIZE));
  const manifestPageSafe = Math.min(manifestPage, manifestTotalPages - 1);
  const pagedManifest = filteredManifest.slice(
    manifestPageSafe * TABLE_PAGE_SIZE,
    (manifestPageSafe + 1) * TABLE_PAGE_SIZE,
  );

  const containerById = useMemo(
    () => new Map((plan?.containers ?? []).map((c) => [c.id, c])),
    [plan?.containers],
  );

  const selectedContainer = useMemo(
    () => (selectedId ? containerById.get(selectedId) ?? null : null),
    [containerById, selectedId],
  );

  const activeCompanyOrder: CompanyOrderBreakdown | null = useMemo(
    () => (trackedCompany && plan ? plan.companyBreakdown.find((b) => b.shippingLine === trackedCompany) ?? null : null),
    [plan, trackedCompany],
  );

  const filteredDiffs = useMemo(() => {
    if (!plan) return [];
    const q = diffSearch.trim().toUpperCase();
    return plan.containers
      .filter((c) => {
        if (trackedCompany && c.shippingLine !== trackedCompany) return false;
        if (
          q &&
          !c.containerNumber.toUpperCase().includes(q) &&
          !c.shippingLine.toUpperCase().includes(q) &&
          !c.companyName.toUpperCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => Number(b.queued) - Number(a.queued) || a.fifoSequence - b.fifoSequence);
  }, [plan, trackedCompany, diffSearch]);

  const diffTotalPages = Math.max(1, Math.ceil(filteredDiffs.length / TABLE_PAGE_SIZE));
  const diffPageSafe = Math.min(diffPage, diffTotalPages - 1);
  const pagedDiffs = filteredDiffs.slice(diffPageSafe * TABLE_PAGE_SIZE, (diffPageSafe + 1) * TABLE_PAGE_SIZE);

  const focusContainer = (c: ContainerPlanDiff, scrollToStage = false) => {
    setSelectedId(c.id);
    setFocusTrigger((v) => v + 1);
    if (scrollToStage) stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const toggleCompanyTrack = (code: string) => {
    if (trackedCompany === code) {
      setTrackedCompany(null);
      return;
    }
    setTrackedCompany(code);
    const first = plan?.containers.find((c) => c.shippingLine === code && !c.queued);
    if (first) {
      setSelectedId(first.id);
      setFocusTrigger((v) => v + 1);
    }
  };

  const presetList = presetsQ.data ?? [];
  const ewsTone =
    plan?.ews.status === 'OVERFLOW' || plan?.ews.status === 'CRITICAL'
      ? 'danger'
      : plan?.ews.status === 'WARNING'
        ? 'warn'
        : 'safe';

  return (
    <div className="space-y-3">
      {/* Header singkat */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold tracking-[-0.02em] text-text-primary md:text-xl">
            Simulasi Penumpukan 3D, Kapasitas &amp; EWS
          </h1>
          <p className="text-xs text-text-secondary">
            Bandingkan Manual FIFO, XGBoost, dan LightGBM secara 1-per-1 dari yard kosong (standar ISO 668: 0 tumpukan 40ft di atas 20ft).
          </p>
        </div>
      </div>

      {/* BAR KENDALI UTAMA YANG SEDERHANA (Hanya 1 pilih data + 3 tombol kapasitas + tombol Lanjutan) */}
      <div className="rounded-xl border border-border-subtle bg-bg-surface p-3.5 shadow-[0_1px_0_0_oklch(0.97_0.005_255/0.04)_inset]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="preset-select" className="text-xs font-semibold text-text-secondary">
              Data Uji
            </label>
            <select
              id="preset-select"
              value={activePresetId}
              disabled={loadPresetMut.isPending || compareMut.isPending}
              onChange={(e) => {
                if (e.target.value !== 'custom_upload') loadPresetMut.mutate({ id: e.target.value });
              }}
              className={`${FIELD_CLASS} font-semibold`}
            >
              {presetList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} — {p.totalTeu} TEU
                </option>
              ))}
              {activePresetId === 'custom_upload' && <option value="custom_upload">{manifestSource}</option>}
            </select>

            <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border-default bg-bg-raised px-3 text-xs font-semibold text-text-primary hover:border-border-strong hover:bg-bg-hover focus-within:ring-2 focus-within:ring-ring">
              <Upload className="h-3.5 w-3.5" aria-hidden />
              Unggah CSV/JSON
              <input
                type="file"
                accept=".json,application/json,.csv,text/csv"
                className="sr-only"
                onChange={(e) => {
                  void handleFileUpload(e.target.files?.[0] ?? null);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-text-secondary">Kapasitas</span>
            <div className="inline-flex rounded-lg border border-border-default bg-bg-sunken p-0.5 text-xs" role="group">
              {(
                [
                  ['safe', 'Aman (<75%)'],
                  ['warning', 'Waspada (~80%)'],
                  ['overflow', 'Over-Capacity (>100%)'],
                ] as Array<[CapacityPresetMode, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  disabled={compareMut.isPending || manifest.length === 0}
                  onClick={() => rerunWith({ capacityMode: id })}
                  className={`cursor-pointer rounded-md px-2.5 py-1.5 font-semibold disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    capacityMode === id
                      ? id === 'overflow'
                        ? 'bg-danger-solid text-text-on-accent'
                        : id === 'warning'
                          ? 'bg-warn-subtle text-warn-text ring-1 ring-warn-border'
                          : 'bg-accent-solid text-text-on-accent'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAdvancedOpen((v) => !v)}
              aria-expanded={advancedOpen}
              className={`inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                advancedOpen
                  ? 'border-accent-border bg-accent-subtle text-accent-text'
                  : 'border-border-default bg-bg-raised text-text-secondary hover:border-border-strong hover:text-text-primary'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
              Lanjutan
              {advancedOpen ? <ChevronUp className="h-3.5 w-3.5" aria-hidden /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden />}
            </button>
          </div>
        </div>

        {/* Pengaturan Lanjutan (tersembunyi secara default agar UI tetap simpel) */}
        {advancedOpen && (
          <div className="mt-3 grid grid-cols-1 gap-3 border-t border-border-subtle pt-3 text-xs sm:grid-cols-3">
            <div>
              <label htmlFor="custom-cap-teu" className="block font-semibold text-text-primary">
                Kapasitas Kustom (TEU) / Bawaan Blok
              </label>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <input
                  id="custom-cap-teu"
                  type="number"
                  min={12}
                  max={20000}
                  value={customCapacityTeu}
                  onChange={(e) => setCustomCapacityTeu(e.target.value)}
                  className={`${FIELD_CLASS} w-24 font-mono`}
                />
                <Button
                  size="sm"
                  disabled={compareMut.isPending || !customCapacityTeu}
                  onClick={() => rerunWith({ capacityMode: 'custom', customTeu: customCapacityTeu })}
                >
                  Pakai TEU
                </Button>
                {activePresetMeta && (
                  <Button
                    size="sm"
                    disabled={compareMut.isPending}
                    onClick={() => rerunWith({ capacityMode: 'preset_default' })}
                  >
                    Bawaan ({activePresetMeta.defaultCapacity.capacityTeu})
                  </Button>
                )}
              </div>
            </div>

            <div>
              <p className="font-semibold text-text-primary">Urutan Kedatangan Manual FIFO</p>
              <div className="mt-1.5 inline-flex rounded-lg border border-border-default bg-bg-sunken p-0.5">
                {(
                  [
                    ['ts_stack', 'ts_stack (RTG)'],
                    ['ts_vessel_atb', 'ts_vessel_atb (Sandar)'],
                  ] as Array<[FifoBasis, string]>
                ).map(([basis, lbl]) => (
                  <button
                    key={basis}
                    type="button"
                    disabled={compareMut.isPending}
                    onClick={() => rerunWith({ fifoBasis: basis })}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                      fifoBasis === basis ? 'bg-accent-solid text-text-on-accent' : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="font-semibold text-text-primary">Kontainer Eksisting di Yard (IN_YARD)</p>
              <label className="mt-2 flex cursor-pointer items-center gap-2 text-text-primary">
                <input
                  type="checkbox"
                  checked={includeBaseline}
                  onChange={(e) => rerunWith({ includeBaseline: e.target.checked })}
                  className="h-4 w-4 accent-accent-solid"
                />
                Sertakan kontainer yang sudah ada di lokasi
              </label>
            </div>
          </div>
        )}
      </div>

      {uploadError && (
        <p role="alert" className="rounded-xl border border-danger-border bg-danger-subtle p-3 text-xs text-danger-text">
          {uploadError}
        </p>
      )}
      {loadPresetMut.isError && <ErrorState error={loadPresetMut.error as Error} onRetry={() => loadPresetMut.mutate({ id: activePresetId })} />}
      {compareMut.isError && (
        <ErrorState
          error={compareMut.error as Error}
          onRetry={() => compareMut.mutate({ items: manifest, options: buildOptions() })}
        />
      )}

      {(loadPresetMut.isPending || compareMut.isPending) && !plan && (
        <Card title="Menyiapkan Simulasi & Prediksi ML…">
          <Loading label="Menjalankan LightGBM Quantile + XGBoost + K-Prototypes pada data manifes…" />
        </Card>
      )}

      {plan && (
        <>
          {/* 1. STATUS EWS, KAPASITAS & KESELAMATAN ISO 668 */}
          <div
            role="alert"
            className={`rounded-lg border p-3 ${
              ewsTone === 'danger'
                ? 'border-danger-border bg-danger-subtle/75'
                : ewsTone === 'warn'
                  ? 'border-warn-border bg-warn-subtle/75'
                  : 'border-safe-border/70 bg-safe-subtle/50'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge tone={ewsTone}>
                  EWS:{' '}
                  {plan.ews.status === 'OVERFLOW'
                    ? 'OVERFLOW (>100%)'
                    : plan.ews.status === 'CRITICAL'
                      ? 'KRITIS (≥85%)'
                      : plan.ews.status === 'WARNING'
                        ? 'WASPADA (75–84%)'
                        : 'AMAN (<75%)'}
                </Badge>
                <span className="font-mono font-semibold text-text-primary">
                  {plan.ews.physicalTeu}/{plan.ews.capacityTeu} TEU ({pct(plan.ews.physicalRatio)})
                </span>
                {plan.ews.queuedCount > 0 && (
                  <Badge tone="danger">+{plan.ews.queuedCount} antre ({plan.ews.queuedTeu} TEU)</Badge>
                )}
                {plan.ews.rising && (
                  <Badge tone="warn">
                    <TrendingUp className="mr-1 inline h-3 w-3" aria-hidden />
                    Proyeksi +{plan.ews.horizonHours}j → {pct(plan.ews.projectedRatio)}
                  </Badge>
                )}
                {plan.safetyCheck?.iso668Compliant && (
                  <Badge tone="safe">
                    <ShieldCheck className="mr-1 inline h-3 w-3" aria-hidden />
                    ISO 668: 0 tumpuk 40ft/20ft ({plan.safetyCheck.stacks20ft} stack 20ft · {plan.safetyCheck.stacks40ft} stack 40ft)
                  </Badge>
                )}
              </div>

              {plan.overflowQueue.length > 0 && (
                <Button
                  variant="primary"
                  onClick={() => queueRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                >
                  Lihat Antrean ({plan.overflowQueue.length})
                </Button>
              )}
            </div>

            <div className="mt-2.5">
              <ThresholdMeter
                ratio={plan.ews.demandRatio}
                warnAt={0.75}
                critAt={0.85}
                size="md"
                label="Rasio permintaan kapasitas terhadap batas EWS"
              />
            </div>
          </div>

          {/* 2. PANGGUNG SIMULASI 3D LANGSUNG DI ATAS (Bisa Putar Susun Dari Kosong 1-per-1!) */}
          <div ref={stageRef}>
            <Card
              title={
                <span className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-accent-text" aria-hidden />
                  Simulasi 3D: Susun Dari Kosong (1 per 1) &amp; Komparasi Manual vs. XGBoost vs. LightGBM
                </span>
              }
              actions={
                <span className="font-mono text-xs text-text-secondary">
                  {plan.summary.placedContainers} terpasang · {plan.summary.queuedContainers} antre ·{' '}
                  {mlLatencyMs != null ? `${Math.round(mlLatencyMs)} ms` : ''}
                </span>
              }
            >
              <Suspense
                fallback={
                  <div className="flex h-[460px] items-center justify-center rounded-lg border border-border-subtle bg-bg-raised">
                    <Loading label="Memuat panggung simulasi 3D…" />
                  </div>
                }
              >
                <BatchCompareYard3D
                  plan={plan}
                  viewMode={viewMode}
                  onViewModeChange={setViewMode}
                  colorMode={colorMode}
                  onColorModeChange={setColorMode}
                  selectedId={selectedId}
                  onSelect={(c) => setSelectedId(c.id)}
                  trackedCompany={trackedCompany}
                  focusTrigger={focusTrigger}
                  initialBuildEmpty={planStartEmpty}
                />
              </Suspense>
            </Card>
          </div>

          {/* 3. RINGKASAN KOMPARASI 3 ALGORITMA (Manual FIFO vs XGBoost vs LightGBM) */}
          <Card
            title={
              <span className="flex flex-wrap items-center gap-2">
                <GitCompare className="h-4 w-4 text-accent-text" aria-hidden />
                Perbandingan Hasil: Manual FIFO vs. XGBoost vs. LightGBM + K-Prototypes
              </span>
            }
            actions={
              plan.algorithmComparison.hasGroundTruth ? (
                <Badge tone="accent">Validasi Aktual ts_unstack · Bebas Leakage</Badge>
              ) : undefined
            }
          >
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              <div
                className={`rounded-lg border p-3.5 text-xs ${
                  viewMode === 'before'
                    ? 'border-danger-border bg-danger-subtle/60 ring-1 ring-danger-border/50'
                    : 'border-border-subtle bg-bg-sunken/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-danger-text">1. Manual Planner (FIFO)</p>
                  <Badge tone="danger" dot={viewMode === 'before'}>
                    {viewMode === 'before' ? 'Aktif di 3D' : plan.fifoBasis}
                  </Badge>
                </div>
                <dl className="mt-2.5 grid grid-cols-2 gap-2 font-mono text-[11px] tabular">
                  <div>
                    <dt className="font-sans text-text-secondary">Re-handling rencana</dt>
                    <dd className="mt-0.5 text-lg font-bold text-danger-text">{plan.summary.manualRehandlingMoves}×</dd>
                  </div>
                  <div>
                    <dt className="font-sans text-text-secondary">Aktual lapangan</dt>
                    <dd className="mt-0.5 text-lg font-bold text-danger-text">
                      {plan.algorithmComparison.manualActualRehandlingMoves ?? '–'}×
                    </dd>
                  </div>
                </dl>
                <Button className="mt-3 w-full" onClick={() => setViewMode('before')}>
                  {viewMode === 'before' ? 'Sedang ditampilkan di 3D' : 'Lihat Manual FIFO di 3D'}
                </Button>
              </div>

              <div
                className={`rounded-lg border p-3.5 text-xs ${
                  viewMode === 'xgboost'
                    ? 'border-warn-border bg-warn-subtle/60 ring-1 ring-warn-border/50'
                    : 'border-border-subtle bg-bg-sunken/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-warn-text">2. XGBoost (Pembanding)</p>
                  <Badge tone="warn" dot={viewMode === 'xgboost'}>
                    {viewMode === 'xgboost' ? 'Aktif di 3D' : 'Prediksi Titik'}
                  </Badge>
                </div>
                <dl className="mt-2.5 grid grid-cols-2 gap-2 font-mono text-[11px] tabular">
                  <div>
                    <dt className="font-sans text-text-secondary">Re-handling rencana</dt>
                    <dd className="mt-0.5 text-lg font-bold text-warn-text">{plan.summary.xgbRehandlingMoves}×</dd>
                  </div>
                  <div>
                    <dt className="font-sans text-text-secondary">Aktual lapangan</dt>
                    <dd className="mt-0.5 text-lg font-bold text-warn-text">
                      {plan.algorithmComparison.xgboost.actualRehandlingMoves ?? '–'}×
                    </dd>
                  </div>
                </dl>
                <Button className="mt-3 w-full" onClick={() => setViewMode('xgboost')}>
                  {viewMode === 'xgboost' ? 'Sedang ditampilkan di 3D' : 'Lihat XGBoost di 3D'}
                </Button>
              </div>

              <div
                className={`rounded-lg border p-3.5 text-xs ${
                  viewMode === 'after'
                    ? 'border-safe-border bg-safe-subtle/60 ring-1 ring-safe-border/50'
                    : 'border-border-subtle bg-bg-sunken/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-safe-text">3. LightGBM + K-Prototypes</p>
                  <Badge tone="safe" dot={viewMode === 'after'}>
                    {viewMode === 'after' ? 'Aktif di 3D' : 'Model Utama'}
                  </Badge>
                </div>
                <dl className="mt-2.5 grid grid-cols-2 gap-2 font-mono text-[11px] tabular">
                  <div>
                    <dt className="font-sans text-text-secondary">Re-handling rencana</dt>
                    <dd className="mt-0.5 text-lg font-bold text-safe-text">
                      {plan.summary.dockSenseRehandlingMoves}×{' '}
                      <span className="text-xs font-semibold">(-{plan.summary.rehandlingReductionPct}%)</span>
                    </dd>
                  </div>
                  <div>
                    <dt className="font-sans text-text-secondary">Aktual lapangan</dt>
                    <dd className="mt-0.5 text-lg font-bold text-safe-text">
                      {plan.algorithmComparison.lightgbm.actualRehandlingMoves ?? '–'}×
                    </dd>
                  </div>
                </dl>
                <Button className="mt-3 w-full" variant="primary" onClick={() => setViewMode('after')}>
                  {viewMode === 'after' ? 'Sedang ditampilkan di 3D' : 'Lihat LightGBM di 3D'}
                </Button>
              </div>
            </div>
          </Card>

          {/* 4. DAFTAR ANTREAN OVERFLOW (Ringkas saat 0, otomatis terbuka penuh saat over-capacity!) */}
          <div ref={queueRef}>
            <OverflowQueueCard
              title="Daftar Antrean Overflow Simulasi (Bukti Nyata Kapasitas Terlampaui)"
              subtitle={`Kapasitas simulasi dikunci pada ${plan.grid.capacityTeu} TEU / ${plan.grid.totalCapacitySlots} slot (ISO 668 homogen 20ft/40ft).`}
              rows={plan.overflowQueue.map((q) => ({
                queuePosition: q.queuePosition,
                id: q.id,
                containerNumber: q.containerNumber,
                shippingLine: q.shippingLine,
                companyName: q.companyName,
                size: q.size,
                teu: q.teu,
                isoCode: q.isoCode,
                arrivalAt: q.arrivalAt,
                predictedDwellHours: q.predictedDwellHours,
                cluster: q.cluster,
                targetBlockOrZone: q.targetZone,
                reason: q.reason,
              }))}
              totalTeu={plan.ews.queuedTeu}
              compactWhenEmpty
              exportPrefix={`antrean-overflow-simulasi-${activePresetId}`}
            />
          </div>

          {/* 5. TRACKING PESANAN PER PERUSAHAAN + DETAIL KONTAINER BIC */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Card
              className="lg:col-span-7"
              title={
                <span className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-accent-text" aria-hidden />
                  Tracking Pesanan Per Perusahaan ({plan.companyBreakdown.length} Customer)
                </span>
              }
              actions={
                trackedCompany ? (
                  <Button onClick={() => setTrackedCompany(null)}>
                    <X className="h-3.5 w-3.5" aria-hidden /> Reset
                  </Button>
                ) : (
                  <span className="text-xs text-text-secondary">Klik perusahaan untuk sorot di 3D</span>
                )
              }
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {plan.companyBreakdown.slice(0, 8).map((co) => {
                  const isActive = trackedCompany === co.shippingLine;
                  return (
                    <button
                      key={co.shippingLine}
                      type="button"
                      onClick={() => toggleCompanyTrack(co.shippingLine)}
                      aria-pressed={isActive}
                      className={`cursor-pointer rounded-lg border p-2.5 text-left transition-colors ${
                        isActive
                          ? 'border-accent-border bg-accent-subtle'
                          : 'border-border-subtle bg-bg-raised/70 hover:border-border-strong'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-text-primary">
                          <span className="font-mono text-accent-text">{co.shippingLine}</span> · {co.companyName}
                        </span>
                        <Badge tone={co.queuedCount > 0 ? 'danger' : 'neutral'}>{co.containerCount} unit</Badge>
                      </div>
                      <p className="mt-1 text-[11px] text-text-secondary">
                        Re-handling: <strong className="font-mono text-danger-text">{co.manualRehandlingMoves}×</strong> →{' '}
                        <strong className="font-mono text-safe-text">{co.dockSenseRehandlingMoves}×</strong>
                        {co.queuedCount > 0 && <span className="ml-2 font-semibold text-danger-text">· {co.queuedCount} antre</span>}
                      </p>
                    </button>
                  );
                })}
              </div>

              {activeCompanyOrder && (
                <div className="mt-2.5 flex flex-wrap gap-1.5 rounded-lg border border-accent-border bg-bg-raised p-2.5">
                  {activeCompanyOrder.containerIds.slice(0, 18).map((cid, idx) => {
                    const item = containerById.get(cid);
                    if (!item) return null;
                    return (
                      <button
                        key={cid}
                        type="button"
                        onClick={() => focusContainer(item, true)}
                        className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] ${
                          item.id === selectedId
                            ? 'border-accent-border bg-accent-solid text-text-on-accent'
                            : item.queued
                              ? 'border-danger-border bg-danger-subtle text-danger-text'
                              : 'border-border-default bg-bg-page text-text-primary'
                        }`}
                      >
                        #{idx + 1} {item.containerNumber} ({item.size}ft)
                      </button>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card
              className="lg:col-span-5"
              title={
                <span className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-accent-text" aria-hidden />
                  Detail Kontainer Terpilih (BIC)
                </span>
              }
            >
              {!selectedContainer ? (
                <EmptyState title="Pilih satu kontainer">Klik kontainer di 3D untuk melihat rincian FIFO &amp; slot.</EmptyState>
              ) : (
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2 rounded-lg border border-border-default bg-bg-raised p-2.5">
                    <div>
                      <p className="font-mono text-sm font-bold text-text-primary">{selectedContainer.containerNumber}</p>
                      <p className="text-text-secondary">
                        {selectedContainer.companyName} · FIFO #{selectedContainer.fifoSequence} · {selectedContainer.size}ft (
                        {selectedContainer.teu} TEU)
                      </p>
                    </div>
                    {selectedContainer.queued ? (
                      <Badge tone="danger">ANTRE #{selectedContainer.queuePosition}</Badge>
                    ) : (
                      <Badge tone={CLUSTER_BADGE[selectedContainer.cluster].tone}>
                        {CLUSTER_BADGE[selectedContainer.cluster].label}
                      </Badge>
                    )}
                  </div>
                  <dl className="space-y-1.5 text-[11px]">
                    <div className="flex justify-between gap-2">
                      <dt className="text-text-secondary">Waktu Tiba (ATB / Stack)</dt>
                      <dd className="font-mono text-text-primary">
                        {shortTs(selectedContainer.vesselAtbAt)} / {shortTs(selectedContainer.stackedAt)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-text-secondary">Prediksi LGB vs XGB</dt>
                      <dd className="font-mono">
                        <span className="text-safe-text">{fmt1(selectedContainer.predictedDwellHours)}j</span> vs{' '}
                        <span className="text-warn-text">{fmt1(selectedContainer.xgbPredictedDwellHours)}j</span>
                      </dd>
                    </div>
                    {selectedContainer.queued ? (
                      <p className="rounded bg-danger-subtle p-2 text-danger-text">{selectedContainer.queueReason}</p>
                    ) : (
                      <>
                        <div className="flex justify-between gap-2">
                          <dt className="text-text-secondary">Slot Manual FIFO</dt>
                          <dd className="font-mono text-danger-text">
                            B{selectedContainer.manualSlot?.bay}·R{selectedContainer.manualSlot?.row}·T
                            {selectedContainer.manualSlot?.tier} ({selectedContainer.manualSlot?.rehandlingMoves}× blokir)
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-text-secondary">Slot LightGBM</dt>
                          <dd className="font-mono text-safe-text">
                            Blok {selectedContainer.dockSenseSlot?.blockId} B{selectedContainer.dockSenseSlot?.bay}·R
                            {selectedContainer.dockSenseSlot?.row}·T{selectedContainer.dockSenseSlot?.tier} (
                            {selectedContainer.dockSenseSlot?.rehandlingMoves}×)
                          </dd>
                        </div>
                      </>
                    )}
                  </dl>
                  {selectedContainer.movesSaved > 0 && (
                    <p className="flex items-center gap-1 text-safe-text">
                      <Clock className="h-3.5 w-3.5" aria-hidden /> Hemat {selectedContainer.movesSaved}× re-handling (+
                      {fmt1(selectedContainer.movesSaved * 2.5)} menit).
                    </p>
                  )}
                </div>
              )}
            </Card>
          </div>

          {/* 6. PANEL LIPAT DATA MANIFES MENTAH & TABEL DETAIL (Agar halaman utama tidak penuh tabel) */}
          <div className="space-y-2">
            <div className="rounded-lg border border-border-subtle bg-bg-surface">
              <button
                type="button"
                onClick={() => setManifestOpen((v) => !v)}
                aria-expanded={manifestOpen}
                className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left text-xs font-semibold text-text-primary hover:bg-bg-raised"
              >
                <span className="flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-accent-text" aria-hidden />
                  Lihat Data Manifes Mentah &amp; Timestamp Kedatangan ({manifest.length} kontainer · urut {fifoBasis})
                </span>
                {manifestOpen ? <ChevronUp className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
              </button>
              {manifestOpen && (
                <div className="space-y-2.5 border-t border-border-subtle p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-1.5 text-xs text-text-secondary">
                      <Search className="h-3.5 w-3.5" aria-hidden />
                      <input
                        value={manifestSearch}
                        onChange={(e) => {
                          setManifestSearch(e.target.value);
                          setManifestPage(0);
                        }}
                        placeholder="Cari nomor BIC / perusahaan..."
                        className={`${FIELD_CLASS} min-h-8 w-56`}
                      />
                    </label>
                    <Button
                      onClick={() =>
                        downloadCsv(
                          `manifes-baplie-${manifest.length}-${day()}.csv`,
                          SAMPLE_CSV_COLUMNS,
                          manifest as unknown as Array<Record<string, unknown>>,
                        )
                      }
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden /> Unduh CSV
                    </Button>
                  </div>
                  <div className="max-h-64 overflow-auto rounded-lg border border-border-subtle">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-bg-raised text-text-secondary">
                        <tr>
                          <th className="p-2">FIFO #</th>
                          <th className="p-2">Nomor BIC</th>
                          <th className="p-2">Status</th>
                          <th className="p-2">Perusahaan</th>
                          <th className="p-2">Sandar (ATB)</th>
                          <th className="p-2">Tiba Yard (Stack)</th>
                          <th className="p-2">Ukuran</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedManifest.map((it, idx) => {
                          const code = (it.shippingLine ?? it.containerNumber.slice(0, 4)).toUpperCase();
                          return (
                            <tr key={it.id} className="border-t border-border-subtle/70">
                              <td className="p-2 font-mono text-text-secondary">#{manifestPageSafe * TABLE_PAGE_SIZE + idx + 1}</td>
                              <th scope="row" className="p-2 font-mono font-semibold text-text-primary">{it.containerNumber}</th>
                              <td className="p-2">{stateBadge(it.initialState)}</td>
                              <td className="p-2 text-text-primary">{resolveCompanyName(code)}</td>
                              <td className="p-2 font-mono text-text-secondary">{shortTs(it.vesselAtbAt)}</td>
                              <td className="p-2 font-mono text-text-primary">{shortTs(it.stackedAt)}</td>
                              <td className="p-2 font-mono text-text-primary">{it.size}ft</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {manifestTotalPages > 1 && (
                    <div className="flex items-center justify-between text-xs text-text-secondary">
                      <span className="font-mono">
                        Hal. {manifestPageSafe + 1}/{manifestTotalPages}
                      </span>
                      <div className="flex gap-1.5">
                        <Button disabled={manifestPageSafe === 0} onClick={() => setManifestPage((p) => p - 1)}>Sebelumnya</Button>
                        <Button disabled={manifestPageSafe >= manifestTotalPages - 1} onClick={() => setManifestPage((p) => p + 1)}>Berikutnya</Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-border-subtle bg-bg-surface">
              <button
                type="button"
                onClick={() => setDetailTableOpen((v) => !v)}
                aria-expanded={detailTableOpen}
                className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left text-xs font-semibold text-text-primary hover:bg-bg-raised"
              >
                <span className="flex items-center gap-2">
                  <GitCompare className="h-4 w-4 text-accent-text" aria-hidden />
                  Lihat Tabel Perbandingan Slot Semua Kontainer ({plan.containers.length} baris)
                </span>
                {detailTableOpen ? <ChevronUp className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
              </button>
              {detailTableOpen && (
                <div className="space-y-2.5 border-t border-border-subtle p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-1.5 text-xs text-text-secondary">
                      <Search className="h-3.5 w-3.5" aria-hidden />
                      <input
                        value={diffSearch}
                        onChange={(e) => {
                          setDiffSearch(e.target.value);
                          setDiffPage(0);
                        }}
                        placeholder="Cari BIC / perusahaan..."
                        className={`${FIELD_CLASS} min-h-8 w-56`}
                      />
                    </label>
                    <Button
                      onClick={() =>
                        downloadCsv(
                          `perbandingan-${activePresetId}-${day()}.csv`,
                          [
                            { key: 'fifoSequence', label: 'FIFO' },
                            { key: 'containerNumber', label: 'BIC' },
                            { key: 'size', label: 'Ukuran' },
                            { key: 'fifoSortTimestamp', label: 'Waktu Tiba' },
                            { key: 'predictedDwellHours', label: 'LightGBM' },
                            { key: 'xgbPredictedDwellHours', label: 'XGBoost' },
                            { key: 'manualPos', label: 'Manual' },
                            { key: 'dockPos', label: 'LightGBM Slot' },
                          ],
                          filteredDiffs.map((c) => ({
                            fifoSequence: c.fifoSequence,
                            containerNumber: c.containerNumber,
                            size: `${c.size}ft`,
                            fifoSortTimestamp: c.fifoSortTimestamp ? fmtDateTime(c.fifoSortTimestamp) : '',
                            predictedDwellHours: c.predictedDwellHours,
                            xgbPredictedDwellHours: c.xgbPredictedDwellHours ?? '',
                            manualPos: c.manualSlot ? `B${c.manualSlot.bay}R${c.manualSlot.row}T${c.manualSlot.tier}` : 'ANTRE',
                            dockPos: c.dockSenseSlot ? `Blok ${c.dockSenseSlot.blockId} B${c.dockSenseSlot.bay}R${c.dockSenseSlot.row}T${c.dockSenseSlot.tier}` : 'ANTRE',
                          })),
                        )
                      }
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden /> Ekspor CSV
                    </Button>
                  </div>
                  <div className="max-h-72 overflow-auto rounded-lg border border-border-subtle">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-bg-raised text-text-secondary">
                        <tr>
                          <th className="p-2">FIFO #</th>
                          <th className="p-2">BIC / Ukuran</th>
                          <th className="p-2">Manual (FIFO)</th>
                          <th className="p-2">XGBoost</th>
                          <th className="p-2">LightGBM</th>
                          <th className="p-2 text-right">3D</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedDiffs.map((c) => (
                          <tr key={c.id} className="border-t border-border-subtle/70 hover:bg-bg-raised">
                            <td className="p-2 font-mono text-text-secondary">#{c.fifoSequence}</td>
                            <th scope="row" className="p-2 font-mono font-semibold text-text-primary">
                              {c.containerNumber} <span className="font-normal text-text-secondary">({c.size}ft)</span>
                            </th>
                            {c.queued ? (
                              <td colSpan={3} className="p-2">
                                <Badge tone="danger">ANTREAN #{c.queuePosition}</Badge>{' '}
                                <span className="text-[11px] text-danger-text">{c.queueReason}</span>
                              </td>
                            ) : (
                              <>
                                <td className="p-2 font-mono text-text-secondary">
                                  B{c.manualSlot?.bay}·R{c.manualSlot?.row}·T{c.manualSlot?.tier}
                                </td>
                                <td className="p-2 font-mono text-warn-text">
                                  Blok {c.xgbSlot?.blockId} B{c.xgbSlot?.bay}·R{c.xgbSlot?.row}·T{c.xgbSlot?.tier}
                                </td>
                                <td className="p-2 font-mono text-safe-text">
                                  Blok {c.dockSenseSlot?.blockId} B{c.dockSenseSlot?.bay}·R{c.dockSenseSlot?.row}·T
                                  {c.dockSenseSlot?.tier}
                                </td>
                              </>
                            )}
                            <td className="p-2 text-right">
                              <Button onClick={() => focusContainer(c, true)}>Sorot</Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {diffTotalPages > 1 && (
                    <div className="flex items-center justify-between text-xs text-text-secondary">
                      <span className="font-mono">
                        Hal. {diffPageSafe + 1}/{diffTotalPages}
                      </span>
                      <div className="flex gap-1.5">
                        <Button disabled={diffPageSafe === 0} onClick={() => setDiffPage((p) => p - 1)}>Sebelumnya</Button>
                        <Button disabled={diffPageSafe >= diffTotalPages - 1} onClick={() => setDiffPage((p) => p + 1)}>Berikutnya</Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 7. FOOTER AKSI: TERAPKAN KE YARD PRODUKSI & PICU EWS */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-default bg-bg-surface p-3.5">
            <div className="max-w-xl">
              <p className="text-sm font-semibold text-text-primary">Terapkan Skenario ke Yard Produksi &amp; Uji EWS</p>
              <p className="text-xs text-text-secondary">
                Menyinkronkan kapasitas ({plan.ews.capacityTeu} TEU) ke DB, menyimpan kontainer berlebih sebagai{' '}
                <code className="font-mono">QUEUED</code>, dan langsung menyalakan EWS di halaman Peringatan.
              </p>
              {deployBanner && <p role="status" className="mt-1.5 text-xs font-medium text-safe-text">{deployBanner}</p>}
              {deployMut.isError && (
                <p role="alert" className="mt-1.5 text-xs text-danger-text">{(deployMut.error as Error).message}</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                disabled={deployMut.isPending || manifest.length === 0}
                onClick={() => deployMut.mutate({ items: manifest })}
              >
                <Package className="h-3.5 w-3.5" aria-hidden />
                {deployMut.isPending ? 'Menerapkan…' : 'Terapkan ke Yard & Picu EWS'}
              </Button>
              <a
                href="#/alerts"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-danger-border bg-danger-subtle px-3 text-xs font-semibold text-danger-text hover:bg-bg-raised"
              >
                Buka Peringatan &amp; Antrean <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </a>
              <Button onClick={() => onOpenYard(trackedCompany)}>
                Peta Yard <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
