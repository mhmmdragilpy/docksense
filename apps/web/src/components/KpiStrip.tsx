import { AlertTriangle, ArrowUpRight, CheckCircle2, Layers, Package } from 'lucide-react';
import type { YardBlock, YardSummary } from '../lib/types';
import { pct } from '../lib/format';
import { Badge, ThresholdMeter } from './ui';

function KpiTile({
  icon,
  label,
  value,
  href,
  accentStatus,
  footer,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  href: string;
  accentStatus?: 'safe' | 'warn' | 'danger';
  footer?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const statusRing =
    accentStatus === 'danger'
      ? 'border-danger-border/80 bg-danger-subtle/35 hover:border-danger-border'
      : accentStatus === 'warn'
        ? 'border-warn-border/80 bg-warn-subtle/30 hover:border-warn-border'
        : 'border-border-subtle bg-bg-surface hover:border-border-strong';

  return (
    <a
      href={href}
      className={`group flex flex-col justify-between rounded-xl border p-4 shadow-[0_1px_0_0_oklch(0.97_0.005_255/0.04)_inset] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${statusRing}`}
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
            {icon}
            {label}
          </span>
          <ArrowUpRight
            className="h-3.5 w-3.5 text-text-muted opacity-60 group-hover:text-accent-text group-hover:opacity-100"
            aria-hidden
          />
        </div>
        <p className="tabular mt-2 text-2xl font-semibold tracking-[-0.02em] text-text-primary">{value}</p>
        {children}
      </div>
      {footer && <div className="mt-2.5 text-xs text-text-secondary">{footer}</div>}
    </a>
  );
}

/** 4 KPI operasional interaktif: klik tiap kartu langsung lompat ke modul detailnya. */
export function KpiStrip({
  blocks,
  summary,
  alertCount,
  queuedCount = 0,
}: {
  blocks: YardBlock[];
  summary: YardSummary | undefined;
  alertCount: number;
  queuedCount?: number;
}) {
  const current = blocks.reduce((s, b) => s + b.currentTeu, 0);
  const capacity = blocks.reduce((s, b) => s + b.capacityTeu, 0);
  const ratio = capacity ? current / capacity : 0;
  const worstWarning = blocks.length > 0 ? Math.min(...blocks.map((b) => b.warningThresholdRatio)) : 0.75;
  const hasOverflow = queuedCount > 0 || blocks.some((b) => b.status === 'OVERFLOW');
  const occStatus: 'safe' | 'warn' | 'danger' =
    hasOverflow || ratio >= 0.85 ? 'danger' : ratio >= worstWarning ? 'warn' : 'safe';

  const c = summary?.clusters;
  const cTotal = c ? c.FAST + c.MEDIUM + c.SLOW : 0;
  const fastPct = cTotal ? (c!.FAST / cTotal) * 100 : 0;
  const medPct = cTotal ? (c!.MEDIUM / cTotal) * 100 : 0;
  const slowPct = cTotal ? (c!.SLOW / cTotal) * 100 : 0;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <KpiTile
        href="#/yard"
        icon={<Layers className="h-3.5 w-3.5 text-accent-text" aria-hidden />}
        label="Okupansi yard"
        value={pct(ratio)}
        accentStatus={occStatus === 'safe' ? undefined : occStatus}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="font-mono text-[11px] text-text-secondary">
              {current.toLocaleString('id-ID')} / {capacity.toLocaleString('id-ID')} TEU
            </span>
            {queuedCount > 0 && <Badge tone="danger">+{queuedCount} antre</Badge>}
          </div>
        }
      >
        <div className="mt-3">
          <ThresholdMeter ratio={ratio} warnAt={worstWarning} critAt={0.85} label="Okupansi total yard" />
        </div>
      </KpiTile>

      <KpiTile
        href="#/yard"
        icon={<Package className="h-3.5 w-3.5 text-accent-text" aria-hidden />}
        label="Kontainer aktif"
        value={summary ? summary.total.toLocaleString('id-ID') : '–'}
        footer={
          <span>
            tersebar di <strong className="font-mono text-text-primary">{blocks.length}</strong> blok terpantau
          </span>
        }
      />

      <KpiTile
        href="#/analytics"
        icon={<CheckCircle2 className="h-3.5 w-3.5 text-safe-text" aria-hidden />}
        label="Triage K-Prototypes"
        value={c ? `${c.FAST} · ${c.MEDIUM} · ${c.SLOW}` : '–'}
        footer={
          c ? (
            <span className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="text-safe-text">Cepat {c.FAST}</span>
              <span className="text-accent-text">Sedang {c.MEDIUM}</span>
              <span className="text-violet-300">Lambat {c.SLOW}</span>
            </span>
          ) : (
            'memuat triage…'
          )
        }
      >
        {cTotal > 0 && (
          <div
            aria-label={`Proporsi klaster: Cepat ${Math.round(fastPct)}%, Sedang ${Math.round(medPct)}%, Lambat ${Math.round(slowPct)}%`}
            className="mt-3 flex h-1.5 w-full overflow-hidden rounded-full bg-bg-sunken"
          >
            <div className="bg-safe-text" style={{ width: `${fastPct}%` }} />
            <div className="bg-accent-solid" style={{ width: `${medPct}%` }} />
            <div className="bg-violet-300" style={{ width: `${slowPct}%` }} />
          </div>
        )}
      </KpiTile>

      <KpiTile
        href="#/alerts"
        icon={
          <AlertTriangle
            className={`h-3.5 w-3.5 ${alertCount > 0 || queuedCount > 0 ? 'text-danger-text' : 'text-safe-text'}`}
            aria-hidden
          />
        }
        label="Peringatan & Antrean"
        value={String(alertCount)}
        accentStatus={alertCount > 0 || queuedCount > 0 ? 'danger' : undefined}
        footer={
          alertCount === 0 && queuedCount === 0 ? (
            <span className="inline-flex items-center gap-1 text-safe-text">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Semua blok dalam batas aman
            </span>
          ) : (
            <span className="text-danger-text">
              {alertCount} peringatan EWS{queuedCount > 0 ? ` · ${queuedCount} kontainer QUEUED` : ''}
            </span>
          )
        }
      />
    </div>
  );
}
