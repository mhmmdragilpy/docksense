import { AlertTriangle, CheckCircle2, Layers, Package } from 'lucide-react';
import type { YardBlock, YardSummary } from '../lib/types';
import { pct } from '../lib/format';

/** Batas warna okupansi setiap blok: ambangnya berasal dari server (warningThresholdRatio), bukan angka UI. */
const band = (ratio: number, warn: number | undefined) =>
  (warn != null && ratio >= warn + 0.1 ? 'danger' : warn != null && ratio >= warn ? 'warn' : 'safe') as 'danger' | 'warn' | 'safe';

function Kpi({ icon, label, value, band: b, meter, done, children }: {
  icon: React.ReactNode;
  label: string;
  value: string;
  band?: 'danger' | 'warn' | 'safe';
  meter?: number;
  done?: boolean;
  children?: React.ReactNode;
}) {
  const bar = { danger: 'bg-danger-solid', warn: 'bg-warn-text', safe: 'bg-safe-text' } as const;
  return (
    <div className="rounded-lg border border-border-subtle bg-bg-surface p-4">
      <p className="flex items-center gap-2 text-xs text-text-secondary">
        {icon}
        {label}
      </p>
      <p className="tabular mt-1 text-2xl font-semibold text-text-primary">{value}</p>
      {meter != null && b && (
        // Warna tidak sendirian: angka batas ikut tampil di bawah.
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(meter * 100)}
          className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-bg-sunken"
        >
          <div className={`h-full rounded-full ${bar[b]}`} style={{ width: `${Math.min(100, meter * 100)}%` }} />
        </div>
      )}
      {children && <div className="mt-1 text-xs text-text-secondary">{children}</div>}
      {done && (
        <p className="mt-1 flex items-center gap-1 text-xs text-safe-text">
          <CheckCircle2 className="h-3 w-3" aria-hidden /> Semua blok dalam batas aman
        </p>
      )}
    </div>
  );
}

/** 4 KPI: okupansi yard, kontainer aktif, triage seluruh yard, peringatan aktif. */
export function KpiStrip({ blocks, summary, alertCount }: {
  blocks: YardBlock[];
  summary: YardSummary | undefined;
  alertCount: number;
}) {
  const current = blocks.reduce((s, b) => s + b.currentTeu, 0);
  const capacity = blocks.reduce((s, b) => s + b.capacityTeu, 0);
  const ratio = capacity ? current / capacity : 0;
  const worstWarning = Math.min(...blocks.map((b) => b.warningThresholdRatio));
  const c = summary?.clusters;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Kpi
        icon={<Layers className="h-4 w-4" aria-hidden />}
        label="Okupansi yard"
        value={pct(ratio)}
        band={band(ratio, Number.isFinite(worstWarning) ? worstWarning : undefined)}
        meter={ratio}
      >
        <span className="tabular">{current} / {capacity} TEU</span>
      </Kpi>
      <Kpi icon={<Package className="h-4 w-4" aria-hidden />} label="Kontainer aktif" value={summary ? String(summary.total) : '–'}>
        di seluruh yard
      </Kpi>
      <Kpi icon={<CheckCircle2 className="h-4 w-4" aria-hidden />} label="Cepat · sedang · lambat" value={c ? `${c.FAST} · ${c.MEDIUM} · ${c.SLOW}` : '–'}>
        {c ? (
          <>triage seluruh yard{c.tanpaLabel > 0 ? ` · ${c.tanpaLabel} belum berlabel` : ''}</>
        ) : (
          'memuat triage…'
        )}
      </Kpi>
      <Kpi
        icon={<AlertTriangle className="h-4 w-4" aria-hidden />}
        label="Peringatan aktif"
        value={String(alertCount)}
        done={alertCount === 0}
      >
        {alertCount > 0 ? 'satu per blok per tingkat' : undefined}
      </Kpi>
    </div>
  );
}
