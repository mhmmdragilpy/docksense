import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Box, Building2, CheckCircle2, Grid2X2, MapPin, MoveRight, Search, X } from 'lucide-react';
import { api, resolveCompanyName, type ContainerRow } from '../lib/api';
import { fmt1 } from '../lib/format';
import { useBlocks, useContainer, useShippingLines, useYardQueue } from '../lib/hooks';
import { BlockMap } from '../components/BlockMap';
import { YardCanvas, YardLegend } from '../components/YardCanvas';
import { RecommendationTable } from '../components/RecommendationTable';
import { Badge, Button, Card, CLUSTER_BADGE, EmptyState, ErrorState, FIELD_CLASS, Loading } from '../components/ui';

const YardBlock3D = lazy(() =>
  import('../components/three/YardBlock3D').then((m) => ({ default: m.YardBlock3D })),
);

const TYPE_LABEL: Record<string, string> = {
  DRY: 'Dry',
  RFR: 'Reefer',
  TNK: 'Tank',
  'O/T': 'Open top',
  OVD: 'Over-dimensional',
  FLT: 'Flat rack',
};

const DOC_LABEL: Record<string, string> = {
  SPPB: 'SPPB (PIB)',
  BC23: 'BC 2.3 (pengeluaran)',
  LAIN2: 'Dokumen lain',
  BCF26: 'BCF 2.6',
  PLP: 'PLP (penimbunan)',
  LELANG: 'Barang lelang',
  TMBLU: 'TMBLU',
  NNMITA: 'NNMITA',
};

function DetailPanel({
  c,
  blockRows,
  rows,
  onTrackCompany,
  onClose,
}: {
  c: ContainerRow;
  blockRows: ContainerRow[];
  rows: ContainerRow[];
  onTrackCompany: (line: string) => void;
  onClose: () => void;
}) {
  const load = new Map<string, number>();
  for (const r of rows) if (r.assignedBlockId) load.set(r.assignedBlockId, (load.get(r.assignedBlockId) ?? 0) + (r.size === 40 ? 2 : 1));
  const alternatives = [...load.entries()]
    .filter(([b]) => b !== c.assignedBlockId)
    .sort((a, b) => a[1] - b[1])
    .slice(0, 3);

  const companyCode = (c.shippingLine ?? c.containerNumber.slice(0, 4)).trim().toUpperCase().slice(0, 4);
  const companyName = resolveCompanyName(companyCode, c.containerNumber);

  // Deteksi kontainer di atas slot yang sama (potensi re-handling aktual pada tumpukan saat ini)
  const aboveInStack = blockRows
    .filter(
      (r) =>
        r.id !== c.id &&
        r.assignedBlockId === c.assignedBlockId &&
        c.bay != null &&
        c.row != null &&
        r.bay === c.bay &&
        r.row === c.row &&
        (r.tier ?? 0) > (c.tier ?? 0),
    )
    .sort((a, b) => (b.tier ?? 0) - (a.tier ?? 0));

  return (
    <div className="space-y-3 rounded-lg border border-border-default bg-bg-raised p-4" role="region" aria-label={`Detail kontainer ${c.containerNumber}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-mono text-sm font-semibold text-text-primary">{c.containerNumber}</p>
          <p className="text-xs text-text-secondary">
            {companyName} (<span className="font-mono">{companyCode}</span>) · {c.size} ft · {fmt1(c.weightTon)} ton
          </p>
        </div>
        <Button aria-label="Tutup detail kontainer" onClick={onClose} className="px-2">
          <X className="h-4 w-4" aria-hidden />
        </Button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {c.predictedCluster && <Badge tone={CLUSTER_BADGE[c.predictedCluster].tone}>{CLUSTER_BADGE[c.predictedCluster].label}</Badge>}
        {c.kprotoCluster != null && (
          <Badge tone={c.kprotoZone ? CLUSTER_BADGE[c.kprotoZone].tone : 'accent'}>
            K-Proto C{c.kprotoCluster}{c.kprotoZone ? ` · ${CLUSTER_BADGE[c.kprotoZone].label}` : ''}
          </Badge>
        )}
        {c.origin === 'SIMULASI' && <Badge tone="warn">SIMULASI</Badge>}
        <Badge>
          {c.riskLevel === 'LOW'
            ? 'Risiko rendah'
            : c.riskLevel === 'MEDIUM'
              ? 'Risiko sedang'
              : c.riskLevel === 'HIGH'
                ? 'Risiko tinggi'
                : 'Risiko –'}
        </Badge>
      </div>

      {/* Tracking Siklus Hidup & Akses Tumpukan */}
      <div className="rounded-md border border-border-subtle bg-bg-surface p-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-semibold text-text-primary">
            <MapPin className="h-3.5 w-3.5 text-accent-text" aria-hidden />
            Tracking Status &amp; Akses Tumpukan
          </span>
          <button
            type="button"
            onClick={() => onTrackCompany(companyCode)}
            className="cursor-pointer rounded text-[11px] font-semibold text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Lacak semua {companyCode}
          </button>
        </div>
        <ol className="mt-2 space-y-1.5 border-l border-border-default pl-2.5 text-[11px] text-text-secondary">
          <li>
            <span className="font-medium text-text-primary">1. Manifes ({c.origin}):</span> {companyName} · Dokumen{' '}
            {c.jobDelDoctype ?? '–'}
          </li>
          <li>
            <span className="font-medium text-text-primary">2. Prediksi ML:</span> q50 {fmt1(c.predictedDwellHours)} jam ·
            Zona {c.kprotoZone ?? c.predictedCluster ?? '–'}
          </li>
          <li>
            <span className="font-medium text-text-primary">3. Posisi Yard:</span> Blok {c.assignedBlockId ?? '—'} · B
            {c.bay ?? '–'} · R{c.row ?? '–'} · T{c.tier ?? '–'}
          </li>
          <li>
            <span className="font-medium text-text-primary">4. Akses Crane RTG:</span>{' '}
            {aboveInStack.length === 0 ? (
              <span className="inline-flex items-center gap-1 text-safe-text">
                <CheckCircle2 className="h-3 w-3" aria-hidden /> Bebas hambatan (siap angkat langsung)
              </span>
            ) : (
              <span className="text-warn-text">
                Ada {aboveInStack.length} unit di atasnya ({aboveInStack.map((x) => x.containerNumber).join(', ')})
              </span>
            )}
          </li>
        </ol>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div><dt className="text-text-secondary">q25</dt><dd className="tabular text-text-primary">{fmt1(c.predictedP25Hours)} jam</dd></div>
        <div><dt className="text-text-secondary">LightGBM q50</dt><dd className="tabular font-semibold text-text-primary">{fmt1(c.predictedDwellHours)} jam</dd></div>
        <div><dt className="text-text-secondary">q75</dt><dd className="tabular text-text-primary">{fmt1(c.predictedP75Hours)} jam</dd></div>
        <div><dt className="text-text-secondary">q90</dt><dd className="tabular text-text-primary">{fmt1(c.predictedP90Hours)} jam</dd></div>
        {c.xgbPredictedDwellHours != null && (
          <div className="col-span-2">
            <dt className="text-text-secondary">Pembanding XGBoost</dt>
            <dd className="tabular text-text-primary">
              {fmt1(c.xgbPredictedDwellHours)} jam
              {c.predictedDwellHours != null && (
                <span className="ml-1.5 text-text-secondary">
                  (selisih {((c.predictedDwellHours - c.xgbPredictedDwellHours) >= 0 ? '+' : '')}{fmt1(c.predictedDwellHours - c.xgbPredictedDwellHours)} jam)
                </span>
              )}
            </dd>
          </div>
        )}
        <div className="col-span-2"><dt className="text-text-secondary">Interval konformal 90%</dt><dd className="tabular text-text-primary">{fmt1(c.ciLowHours)} – {fmt1(c.ciHighHours)} jam</dd></div>
        <div className="col-span-2"><dt className="text-text-secondary">Slot</dt><dd className="text-text-primary">Blok {c.assignedBlockId ?? '—'} · bay {c.bay ?? '–'} · row {c.row ?? '–'} · tier {c.tier ?? '–'}</dd></div>
      </dl>
      {/* Apa yang dimasukkan ke model. Tanpa ini angka prediksi hanya bisa dipercaya atau tidak. */}
      <details className="rounded-md border border-border-subtle">
        <summary className="cursor-pointer rounded px-2 py-2 text-xs font-semibold text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Dasar prediksi
        </summary>
        <dl className="grid grid-cols-2 gap-2 border-t border-border-subtle p-2 text-xs">
          <div><dt className="text-text-secondary">Tipe</dt><dd className="text-text-primary">{c.ctrType ? TYPE_LABEL[c.ctrType] ?? c.ctrType : 'tidak tercatat'}</dd></div>
          <div><dt className="text-text-secondary">Dokumen</dt><dd className="text-text-primary">{c.jobDelDoctype ? DOC_LABEL[c.jobDelDoctype] ?? c.jobDelDoctype : 'tidak tercatat'}</dd></div>
          <div><dt className="text-text-secondary">Lead BAPLIE→ATB</dt><dd className="tabular text-text-primary">{c.leadBaplieAtbHours != null ? `${fmt1(c.leadBaplieAtbHours)} jam` : 'tidak tercatat'}</dd></div>
          <div><dt className="text-text-secondary">Berat</dt><dd className="tabular text-text-primary">{fmt1(c.weightTon)} ton</dd></div>
        </dl>
        <p className="border-t border-border-subtle p-2 text-xs leading-relaxed text-text-secondary">
          Model memakai tipe, dokumen, lead time, berat, ukuran, jam kedatangan, bulan, hari, dan blok. Data “tidak tercatat” berasal dari manifest lama yang belum membawa fitur tersebut.
        </p>
      </details>
      {alternatives.length > 0 && (
        <div>
          <p className="text-xs font-medium text-text-primary">Blok alternatif (paling longgar)</p>
          <ul className="mt-1 space-y-1 text-xs text-text-secondary">
            {alternatives.map(([b, teu]) => (
              <li key={b} className="flex items-center gap-1">
                <MoveRight className="h-3 w-3" aria-hidden /> Blok {b} · terpakai {teu} TEU
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function Yard({
  selectedId,
  onOpenContainer,
  initialBlockId = null,
  trackedCompany = null,
  onTrackedCompanyChange,
}: {
  selectedId?: string | null;
  onOpenContainer: (c: ContainerRow) => void;
  initialBlockId?: string | null;
  trackedCompany?: string | null;
  onTrackedCompanyChange?: (line: string | null) => void;
}) {
  const blocks = useBlocks();
  const shippingLines = useShippingLines();
  const yardQueue = useYardQueue();
  const [blockId, setBlockId] = useState(initialBlockId ?? '');
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [bicQuery, setBicQuery] = useState('');
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [localCompany, setLocalCompany] = useState<string | null>(trackedCompany);

  const activeCompany = onTrackedCompanyChange ? trackedCompany : localCompany;
  const setCompany = (next: string | null) => {
    if (onTrackedCompanyChange) onTrackedCompanyChange(next);
    else setLocalCompany(next);
  };

  const containers = useQuery({
    queryKey: ['containers', 'block', blockId],
    queryFn: () => api.containers({ block: blockId, limit: 500 }),
    enabled: Boolean(blockId),
  });
  const all = useQuery({ queryKey: ['containers', 'blocks-load'], queryFn: () => api.containers({ limit: 500 }) });

  // Pencarian lintas semua blok berdasarkan nomor unik BIC / ID / kode perusahaan
  const trimmedQuery = bicQuery.trim();
  const searchHits = useQuery({
    queryKey: ['containers', 'bic-search', trimmedQuery],
    queryFn: () => api.containers({ search: trimmedQuery, limit: 8 }),
    enabled: trimmedQuery.length >= 2,
  });

  // Ambil daftar kontainer milik perusahaan yang sedang dilacak (lintas semua blok)
  const companyContainers = useQuery({
    queryKey: ['containers', 'company-order', activeCompany],
    queryFn: () => api.containers({ shippingLine: activeCompany!, limit: 120 }),
    enabled: Boolean(activeCompany),
  });

  useEffect(() => {
    if (initialBlockId && blocks.data?.some((b) => b.blockId === initialBlockId)) {
      setBlockId(initialBlockId);
    }
  }, [initialBlockId, blocks.data]);

  useEffect(() => {
    if (blockId || !blocks.data?.length) return;
    setBlockId((blocks.data.find((b) => b.currentTeu > 0) ?? blocks.data[0]).blockId);
  }, [blocks.data, blockId]);

  const containerRes = containers.data;
  const block = blocks.data?.find((b) => b.blockId === blockId);
  const rows = containerRes?.data ?? [];
  const picked = useContainer(selectedId ?? null);
  const selected = picked.data ?? rows.find((rr) => rr.id === selectedId) ?? null;

  // Sinkronkan blok aktif bila kontainer terpilih berada di blok lain (mis. dibuka dari Dashboard / pencarian)
  useEffect(() => {
    if (selected?.assignedBlockId && selected.assignedBlockId !== blockId && blocks.data?.some((b) => b.blockId === selected.assignedBlockId)) {
      setBlockId(selected.assignedBlockId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  const activeCompanySummary = useMemo(
    () => (activeCompany ? (shippingLines.data ?? []).find((s) => s.shippingLine === activeCompany) ?? null : null),
    [shippingLines.data, activeCompany],
  );

  const jumpToContainer = (c: ContainerRow) => {
    if (c.assignedBlockId && c.assignedBlockId !== blockId) {
      setBlockId(c.assignedBlockId);
    }
    if (selectedId !== c.id) {
      onOpenContainer(c);
    }
    setFocusTrigger((v) => v + 1);
    setBicQuery('');
  };

  return (
    <div className="space-y-4 md:space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-text-primary">Peta yard &amp; pelacakan kontainer</h1>
        <p className="text-sm text-text-secondary">
          Lacak peti kemas berdasarkan nomor unik BIC maupun pesanan per perusahaan lintas blok dalam tampilan 3D dan 2D.
        </p>
      </div>

      {(yardQueue.data?.totalQueued ?? 0) > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-subtle px-4 py-2.5 text-xs"
        >
          <span className="flex items-center gap-2 font-medium text-danger-text">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
            <strong>{yardQueue.data!.totalQueued} kontainer ({yardQueue.data!.totalQueuedTeu} TEU)</strong> sedang menunggu
            di Daftar Antrean Overflow (QUEUED) karena kapasitas blok penuh.
          </span>
          <a
            href="#/alerts"
            className="rounded-md border border-danger-border bg-bg-page px-2.5 py-1 font-semibold text-danger-text hover:bg-bg-raised"
          >
            Buka Daftar Antrean &amp; EWS →
          </a>
        </div>
      )}

      {/* Bar Pelacakan Lintas Blok: Nomor BIC & Pesanan Perusahaan */}
      <Card
        title={
          <span className="flex items-center gap-2">
            <Search className="h-4 w-4 text-accent-text" aria-hidden />
            Pelacakan Kontainer (BIC) &amp; Pesanan Perusahaan
          </span>
        }
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* Pencarian per kontainer unik BIC */}
          <div className="relative">
            <label htmlFor="yard-bic-search" className="text-xs font-medium text-text-secondary">
              Cari Nomor Unik BIC (Lintas Semua Blok)
            </label>
            <div className="mt-1 flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary" aria-hidden />
                <input
                  id="yard-bic-search"
                  value={bicQuery}
                  onChange={(e) => setBicQuery(e.target.value)}
                  placeholder="Ketik nomor BIC, mis. MSKU, TCLU, TRHU..."
                  className={`${FIELD_CLASS} w-full pr-8 pl-8 font-mono placeholder:font-sans`}
                />
                {bicQuery && (
                  <button
                    type="button"
                    aria-label="Hapus pencarian BIC"
                    onClick={() => setBicQuery('')}
                    className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-text-secondary hover:text-text-primary"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                )}
              </div>
            </div>
            {trimmedQuery.length >= 2 && (
              <div className="mt-1.5 max-h-52 overflow-auto rounded-md border border-border-default bg-bg-page p-1.5 text-xs">
                {searchHits.isLoading ? (
                  <p className="p-2 text-text-secondary">Mencari di semua blok…</p>
                ) : (searchHits.data?.data ?? []).length === 0 ? (
                  <p className="p-2 text-text-secondary">Tidak ditemukan kontainer dengan kode “{trimmedQuery}”.</p>
                ) : (
                  <ul className="space-y-1">
                    {(searchHits.data?.data ?? []).map((hit) => {
                      const code = (hit.shippingLine ?? hit.containerNumber.slice(0, 4)).toUpperCase();
                      return (
                        <li key={hit.id}>
                          <button
                            type="button"
                            onClick={() => jumpToContainer(hit)}
                            className="flex w-full cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-left hover:bg-bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <div>
                              <span className="font-mono font-semibold text-text-primary">{hit.containerNumber}</span>
                              <span className="ml-2 text-[11px] text-text-secondary">{resolveCompanyName(code)}</span>
                            </div>
                            <span className="font-mono text-[11px] text-accent-text">
                              Blok {hit.assignedBlockId ?? '—'} · B{hit.bay ?? '–'}R{hit.row ?? '–'}T{hit.tier ?? '–'}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Pelacakan Pesanan Per Perusahaan */}
          <div>
            <label htmlFor="yard-company-track" className="text-xs font-medium text-text-secondary">
              Lacak Pesanan Per Perusahaan (Customer Dermaga/Depo)
            </label>
            <div className="mt-1 flex items-center gap-2">
              <select
                id="yard-company-track"
                value={activeCompany ?? ''}
                onChange={(e) => {
                  const val = e.target.value || null;
                  setCompany(val);
                  if (val) {
                    const info = (shippingLines.data ?? []).find((s) => s.shippingLine === val);
                    if (info?.blocks.length && !info.blocks.includes(blockId)) {
                      setBlockId(info.blocks[0]);
                    }
                  }
                }}
                className={`${FIELD_CLASS} flex-1`}
              >
                <option value="">Semua perusahaan ({shippingLines.data?.length ?? 0} aktif di yard)</option>
                {(shippingLines.data ?? []).map((s) => (
                  <option key={s.shippingLine} value={s.shippingLine}>
                    {s.shippingLine} · {s.companyName} ({s.count} unit · {s.teu} TEU · Blok {s.blocks.join(', ') || '–'})
                  </option>
                ))}
              </select>
              {activeCompany && (
                <Button onClick={() => setCompany(null)}>
                  <X className="h-3.5 w-3.5" aria-hidden /> Reset
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Strip Detail Pesanan Perusahaan yang Sedang Dilacak */}
        {activeCompany && activeCompanySummary && (
          <div className="mt-3 rounded-lg border border-accent-border bg-accent-subtle/60 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-accent-text" aria-hidden />
                <span className="font-semibold text-text-primary">
                  {activeCompanySummary.shippingLine} · {activeCompanySummary.companyName}
                </span>
                <Badge tone="accent">
                  {activeCompanySummary.count} kontainer · {activeCompanySummary.teu} TEU
                </Badge>
                {activeCompanySummary.avgDwellHours != null && (
                  <span className="font-mono text-text-secondary">
                    Ø Dwell {fmt1(activeCompanySummary.avgDwellHours)} jam
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-text-secondary">Sebaran blok:</span>
                {activeCompanySummary.blocks.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setBlockId(b)}
                    className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      b === blockId
                        ? 'border-accent-border bg-accent-solid text-text-on-accent'
                        : 'border-border-default bg-bg-page text-text-primary hover:border-accent-border'
                    }`}
                  >
                    Blok {b}
                  </button>
                ))}
              </div>
            </div>

            {(companyContainers.data?.data ?? []).length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-text-secondary">Lompat cepat ke unit:</span>
                {(companyContainers.data?.data ?? []).slice(0, 10).map((cc) => (
                  <button
                    key={cc.id}
                    type="button"
                    onClick={() => jumpToContainer(cc)}
                    className={`cursor-pointer rounded border px-1.5 py-0.5 font-mono text-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      cc.id === selectedId
                        ? 'border-accent-border bg-accent-solid text-text-on-accent'
                        : 'border-border-subtle bg-bg-page text-text-primary hover:border-accent-border'
                    }`}
                  >
                    {cc.containerNumber} (Blok {cc.assignedBlockId ?? '–'})
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Peta Digital Twin 3D/2D dipromosikan di atas fold agar langsung terlihat saat membuka Yard */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs font-semibold text-text-secondary">
            Blok aktif
            <select
              value={blockId}
              onChange={(e) => setBlockId(e.target.value)}
              className={`${FIELD_CLASS} font-mono font-semibold`}
            >
              {(blocks.data ?? []).map((b) => (
                <option key={b.blockId} value={b.blockId}>
                  Blok {b.blockId} ({Math.round(b.occupancyRatio * 100)}%{b.queuedContainers ? ` · +${b.queuedContainers} antre` : ''})
                </option>
              ))}
            </select>
          </label>
          <YardLegend />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:gap-5 lg:grid-cols-3">
        <Card
          className="lg:col-span-2"
          title={`Tata letak blok ${blockId || '–'}`}
          actions={
            <div className="inline-flex rounded-lg border border-border-default bg-bg-sunken p-0.5" role="group" aria-label="Mode tampilan peta yard">
              <button
                type="button"
                onClick={() => setViewMode('3d')}
                className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  viewMode === '3d' ? 'bg-accent-solid text-text-on-accent' : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <Box className="h-3.5 w-3.5" aria-hidden />
                Digital Twin 3D
              </button>
              <button
                type="button"
                onClick={() => setViewMode('2d')}
                className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  viewMode === '2d' ? 'bg-accent-solid text-text-on-accent' : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <Grid2X2 className="h-3.5 w-3.5" aria-hidden />
                Peta 2D
              </button>
            </div>
          }
        >
          {/* Di layar sempit detail muncul tepat setelah peta, sebelum tabel panjang. */}
          {selected && (
            <div className="mb-4 lg:hidden">
              <DetailPanel
                c={selected}
                blockRows={rows}
                rows={all.data?.data ?? rows}
                onTrackCompany={(line) => setCompany(line)}
                onClose={() => onOpenContainer(selected)}
              />
            </div>
          )}
          {!block ? (
            <Loading label="Menunggu blok…" />
          ) : containers.isError ? (
            <ErrorState error={containers.error as Error} onRetry={() => void containers.refetch()} />
          ) : containers.isLoading ? (
            <Loading label="Memuat kontainer blok…" />
          ) : (
            <>
              <p className="mb-2 text-xs text-text-secondary">
                Kapasitas {block.maxBays} bay × {block.maxRows} row × {block.maxTiers} tier · <span className="tabular">{block.currentTeu}/{block.capacityTeu}</span> TEU
              </p>
              {viewMode === '3d' ? (
                <Suspense
                  fallback={
                    <div className="flex h-[360px] items-center justify-center rounded-lg border border-border-subtle bg-bg-raised sm:h-[400px]">
                      <Loading label="Memuat Digital Twin 3D blok…" />
                    </div>
                  }
                >
                  <YardBlock3D
                    key={`3d-${block.blockId}`}
                    containers={rows}
                    blockId={block.blockId}
                    maxBays={block.maxBays}
                    maxRows={block.maxRows}
                    maxTiers={block.maxTiers}
                    selectedId={selectedId}
                    trackedCompany={activeCompany}
                    focusTrigger={focusTrigger}
                    onSelect={onOpenContainer}
                  />
                </Suspense>
              ) : (
                <YardCanvas
                  key={block.blockId}
                  containers={rows}
                  blockId={block.blockId}
                  maxBays={block.maxBays}
                  maxRows={block.maxRows}
                  maxTiers={block.maxTiers}
                  selectedId={selectedId}
                  trackedCompany={activeCompany}
                  onSelect={onOpenContainer}
                />
              )}
            </>
          )}
        </Card>

        <div className="hidden lg:block">
          {selected ? (
            <DetailPanel
              c={selected}
              blockRows={rows}
              rows={all.data?.data ?? rows}
              onTrackCompany={(line) => setCompany(line)}
              onClose={() => onOpenContainer(selected)}
            />
          ) : (
            <Card title="Detail kontainer">
              <EmptyState title="Belum ada kontainer dipilih">Klik tumpukan di peta atau cari nomor BIC di atas.</EmptyState>
            </Card>
          )}
        </div>
      </div>

      <Card title="Status seluruh blok &amp; tren okupansi">
        {blocks.isError ? (
          <ErrorState error={blocks.error as Error} onRetry={() => void blocks.refetch()} />
        ) : blocks.isLoading ? (
          <Loading label="Memuat blok…" />
        ) : (
          <BlockMap blocks={blocks.data ?? []} activeBlock={blockId} onSelect={setBlockId} />
        )}
      </Card>

      <Card title="Kontainer di blok ini">
        <RecommendationTable
          rows={rows}
          isLoading={containers.isLoading}
          error={containers.error as Error | null}
          onRetry={() => void containers.refetch()}
          onSelect={onOpenContainer}
          selectedId={selectedId}
        />
      </Card>
    </div>
  );
}
