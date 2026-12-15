import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Box,
  CheckCircle2,
  Compass,
  Layers,
  Package,
  Play,
  Upload,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAlerts, useBlocks, useYardQueue, useYardSummary } from '../lib/hooks';
import { pct } from '../lib/format';
import type { Tab } from '../lib/router';
import { KpiStrip } from '../components/KpiStrip';
import { RecommendationTable } from '../components/RecommendationTable';
import { IngestDialog } from '../components/IngestDialog';
import { ModelCard } from '../components/ModelCard';
import { DEMO_SCENARIOS, type DemoLaunchConfig } from '../components/CommandDemoModal';
import { Badge, Button, Card, ErrorState, KpiSkeleton, ThresholdMeter } from '../components/ui';

export interface PageProps {
  onOpenContainer: (c: import('../lib/api').ContainerRow) => void;
  selectedId?: string | null;
  onOpenBlock?: (blockId: string) => void;
  onLaunchDemo?: (tab: Tab, cfg?: DemoLaunchConfig, stepId?: string) => void;
  onOpenCommand?: () => void;
}

const BLOCK_STATUS_META = {
  OVERFLOW: { label: 'Overflow', tone: 'danger' as const },
  CRITICAL: { label: 'Kritis', tone: 'danger' as const },
  WARNING: { label: 'Waspada', tone: 'warn' as const },
  NORMAL: { label: 'Aman', tone: 'safe' as const },
};

export function Dashboard({
  onOpenContainer,
  selectedId,
  onOpenBlock,
  onLaunchDemo,
  onOpenCommand,
}: PageProps) {
  const blocks = useBlocks();
  const alerts = useAlerts();
  const summary = useYardSummary();
  const queue = useYardQueue();
  const [offset, setOffset] = useState(0);
  const PAGE = 50;
  const containers = useQuery({
    queryKey: ['containers', 'all', Math.floor(offset / PAGE)],
    queryFn: () => api.containers({ offset: Math.floor(offset / PAGE) * PAGE, limit: PAGE }),
  });
  const [ingestOpen, setIngestOpen] = useState(false);
  const [banner, setBanner] = useState<{ msg: string; demo: boolean } | null>(null);

  const rows = containers.data?.data ?? [];
  const total = containers.data?.total ?? 0;
  const demoCount = rows.filter((r) => r.origin === 'SIMULASI').length;
  const topAlerts = (alerts.data ?? []).slice(0, 3);
  const blockList = blocks.data ?? [];
  const queuedCount = queue.data?.totalQueued ?? 0;

  return (
    <div className="space-y-5">
      {/* Header halaman operasional */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-[-0.02em] text-text-primary">Ringkasan shift</h1>
          <p className="mt-0.5 text-sm text-text-secondary">
            Kendali penumpukan peti kemas multi-perusahaan untuk operasional dermaga, depo, dan evaluasi model ML.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() =>
              onLaunchDemo
                ? onLaunchDemo(
                    DEMO_SCENARIOS[0].tab,
                    DEMO_SCENARIOS[0].workflowConfig,
                    DEMO_SCENARIOS[0].id,
                  )
                : onOpenCommand?.()
            }
          >
            <Play className="h-3.5 w-3.5 text-accent-text" aria-hidden />
            Mulai Tur Demo 3D
          </Button>
          <Button variant="primary" onClick={() => setIngestOpen(true)}>
            <Package className="h-3.5 w-3.5" aria-hidden />
            Masukkan manifest
          </Button>
        </div>
      </div>

      {/* Pita Aksi Cepat Alur Operasional 4 Tahap — setiap kartu interaktif & langsung beraksi */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setIngestOpen(true)}
          className="group flex cursor-pointer flex-col justify-between rounded-xl border border-border-subtle bg-bg-surface p-3.5 text-left hover:border-accent-border hover:bg-bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-primary">
              <Upload className="h-3.5 w-3.5 text-accent-text" aria-hidden />
              1. Data Manifes BAPLIE
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-text-muted group-hover:text-accent-text" aria-hidden />
          </div>
          <p className="mt-1.5 text-[11px] leading-snug text-text-secondary">
            Unggah daftar peti kemas multi-perusahaan (JSON/CSV) untuk diprediksi langsung.
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            onLaunchDemo
              ? onLaunchDemo('workflow', DEMO_SCENARIOS[0].workflowConfig, DEMO_SCENARIOS[0].id)
              : (location.hash = '#/workflow')
          }
          className="group flex cursor-pointer flex-col justify-between rounded-xl border border-border-subtle bg-bg-surface p-3.5 text-left hover:border-accent-border hover:bg-bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-primary">
              <Layers className="h-3.5 w-3.5 text-safe-text" aria-hidden />
              2. Simulasi Susun 1-per-1
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-text-muted group-hover:text-accent-text" aria-hidden />
          </div>
          <p className="mt-1.5 text-[11px] leading-snug text-text-secondary">
            Bandingkan Manual FIFO vs XGBoost vs LightGBM dari yard kosong (ISO 668).
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            onLaunchDemo
              ? onLaunchDemo('workflow', DEMO_SCENARIOS[1].workflowConfig, DEMO_SCENARIOS[1].id)
              : (location.hash = '#/alerts')
          }
          className="group flex cursor-pointer flex-col justify-between rounded-xl border border-border-subtle bg-bg-surface p-3.5 text-left hover:border-danger-border hover:bg-bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-primary">
              <AlertTriangle className="h-3.5 w-3.5 text-warn-text" aria-hidden />
              3. Uji Over-Capacity &amp; EWS
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-text-muted group-hover:text-danger-text" aria-hidden />
          </div>
          <p className="mt-1.5 text-[11px] leading-snug text-text-secondary">
            Uji 510 kontainer riil melampaui kapasitas hingga memicu EWS &amp; Antrean Overflow.
          </p>
        </button>

        <a
          href="#/analytics"
          className="group flex flex-col justify-between rounded-xl border border-border-subtle bg-bg-surface p-3.5 text-left hover:border-accent-border hover:bg-bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-primary">
              <BarChart3 className="h-3.5 w-3.5 text-accent-text" aria-hidden />
              4. Bukti Ilmiah ML (52k)
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-text-muted group-hover:text-accent-text" aria-hidden />
          </div>
          <p className="mt-1.5 text-[11px] leading-snug text-text-secondary">
            Lihat uji Wilcoxon LightGBM vs XGBoost, K-Prototypes, dan Confusion Matrix.
          </p>
        </a>
      </div>

      {banner && (
        <p
          role="status"
          className={`flex flex-wrap items-center gap-2 rounded-xl border p-3 text-xs ${
            banner.demo
              ? 'border-warn-border bg-warn-subtle text-warn-text'
              : 'border-accent-border bg-accent-subtle text-accent-text'
          }`}
        >
          {banner.demo && <Badge tone="warn">SIMULASI</Badge>}
          {banner.msg}
        </p>
      )}

      {/* 4 KPI Utama Interaktif */}
      {blocks.isError && <ErrorState error={blocks.error as Error} onRetry={() => void blocks.refetch()} />}
      {blocks.isLoading ? (
        <KpiSkeleton />
      ) : (
        <KpiStrip
          blocks={blockList}
          summary={summary.data}
          alertCount={(alerts.data ?? []).length}
          queuedCount={queuedCount}
        />
      )}

      {/* Ringkasan Kesehatan Blok + Perlu Perhatian berdampingan (irama ruang proporsional 7:5) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card
          className="lg:col-span-7"
          title={
            <span className="flex items-center gap-2">
              <Box className="h-4 w-4 text-accent-text" aria-hidden />
              Kesehatan Blok Yard
            </span>
          }
          subtitle="Klik blok untuk membuka peta Digital Twin 3D & pelacakan kontainer"
          actions={
            <a
              href="#/yard"
              className="inline-flex items-center gap-1 rounded text-xs font-semibold text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Peta Yard <ArrowRight className="h-3 w-3" aria-hidden />
            </a>
          }
        >
          {blocks.isLoading ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="ds-skeleton h-16 rounded-lg bg-bg-raised" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {blockList.map((b) => {
                const meta = BLOCK_STATUS_META[b.status];
                return (
                  <button
                    key={b.blockId}
                    type="button"
                    onClick={() => (onOpenBlock ? onOpenBlock(b.blockId) : (location.hash = '#/yard'))}
                    className="group cursor-pointer rounded-lg border border-border-subtle bg-bg-sunken/70 p-3 text-left hover:border-border-strong hover:bg-bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-text-primary">Blok {b.blockId}</span>
                      <Badge tone={meta.tone} dot>
                        {meta.label}
                      </Badge>
                    </div>
                    <div className="mt-2">
                      <ThresholdMeter
                        ratio={b.occupancyRatio}
                        warnAt={b.warningThresholdRatio}
                        critAt={0.85}
                        label={`Okupansi blok ${b.blockId}`}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="text-text-secondary">
                        <strong className="text-text-primary">{pct(b.occupancyRatio)}</strong> · {b.currentTeu}/
                        {b.capacityTeu} TEU
                      </span>
                      {(b.queuedContainers ?? 0) > 0 && (
                        <span className="font-semibold text-danger-text">+{b.queuedContainers} antre</span>
                      )}
                    </div>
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
              <AlertTriangle
                className={`h-4 w-4 ${topAlerts.length > 0 ? 'text-danger-text' : 'text-safe-text'}`}
                aria-hidden
              />
              Perlu perhatian
            </span>
          }
          actions={
            <a
              href="#/alerts"
              className="inline-flex items-center gap-1 rounded text-xs font-semibold text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Semua peringatan <ArrowRight className="h-3 w-3" aria-hidden />
            </a>
          }
        >
          {alerts.isError ? (
            <ErrorState error={alerts.error as Error} onRetry={() => void alerts.refetch()} />
          ) : topAlerts.length === 0 ? (
            <div className="rounded-lg border border-safe-border/50 bg-safe-subtle/40 p-3.5 text-xs">
              <p className="flex items-center gap-2 font-semibold text-safe-text">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> Semua blok dalam batas aman.
              </p>
              <p className="mt-1 leading-relaxed text-text-secondary">
                Tidak ada blok yang melampaui ambang Waspada (75%). Ingin menguji simulasi lonjakan hingga Overflow?
              </p>
              {onLaunchDemo && (
                <Button
                  size="sm"
                  className="mt-2.5"
                  onClick={() =>
                    onLaunchDemo('workflow', DEMO_SCENARIOS[1].workflowConfig, DEMO_SCENARIOS[1].id)
                  }
                >
                  <Compass className="h-3.5 w-3.5 text-accent-text" aria-hidden />
                  Jalankan Uji Over-Capacity (510)
                </Button>
              )}
            </div>
          ) : (
            <ul className="space-y-2">
              {topAlerts.map((a) => (
                <li
                  key={a.id}
                  className={`rounded-lg border p-2.5 text-xs text-text-primary ${
                    a.severity === 'WARNING'
                      ? 'border-warn-border bg-warn-subtle/80'
                      : 'border-danger-border bg-danger-subtle/80'
                  }`}
                >
                  <div className="mb-1 flex flex-wrap items-center gap-1.5">
                    {a.detectionMode === 'projected' && <Badge tone="accent">Proyeksi</Badge>}
                    <Badge tone={a.severity === 'WARNING' ? 'warn' : 'danger'} dot>
                      {a.severity === 'OVERFLOW' ? 'Overflow' : a.severity === 'CRITICAL' ? 'Kritis' : 'Waspada'}
                    </Badge>
                    <span className="font-mono text-[11px] text-text-secondary">Blok {a.blockId}</span>
                  </div>
                  <p className="leading-snug text-text-primary">{a.message}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {demoCount > 0 && (
        <p className="flex items-center gap-2 text-xs text-warn-text">
          <Badge tone="warn">SIMULASI</Badge> {demoCount} dari {rows.length} kontainer di halaman ini berasal dari data
          demo, bukan BAPLIE nyata.
        </p>
      )}

      <Card title="Rekomendasi penempatan" subtitle="Diurutkan dari prediksi waktu tinggal (dwell time) terpanjang; klik baris untuk membuka lokasi 3D">
        <RecommendationTable
          rows={rows}
          isLoading={containers.isLoading}
          error={containers.error as Error | null}
          onRetry={() => void containers.refetch()}
          onSelect={onOpenContainer}
          selectedId={selectedId}
          page={{ total, offset, limit: PAGE }}
          onPage={setOffset}
        />
      </Card>

      <ModelCard />

      {rows.length === 0 && !containers.isLoading && (
        <Button onClick={() => setIngestOpen(true)}>
          <Upload className="h-3.5 w-3.5" aria-hidden /> Mulai dengan memasukkan manifest
        </Button>
      )}

      <IngestDialog
        open={ingestOpen}
        onClose={() => setIngestOpen(false)}
        onDone={(msg, demo) => {
          setBanner({ msg, demo });
          setIngestOpen(false);
        }}
        blockCount={blockList.length}
      />
    </div>
  );
}
