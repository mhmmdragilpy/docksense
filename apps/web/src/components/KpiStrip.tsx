import { AlertTriangle, CheckCircle2, Layers, Package } from 'lucide-react';
import type { ContainerRow, YardBlock } from '../lib/types';
import { pct } from '../lib/format';

/** Batas warna okupansi (spesifikasi proyek: 80% waspada, 90% kritis). */
const BAND = (r: number) => (r >= 0.9 ? 'danger' : r >= 0.8 ? 'warn' : 'safe') as 'danger' | 'warn' | 'safe';

function Kpi({ icon, label, value, done, band, meter, children }: {
  icon: React.ReactNode;
  label: string;
  value: string;
  done?: boolean;
  band?: 'danger' | 'warn' | 'safe';
  meter?: number;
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
      {meter != null && band && (
        // Warna tidak sendirian: label batas numerik ikut tampil di bawah.
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-bg-sunken" aria-hidden>
          <div className={`h-full rounded-full ${bar[band]}`} style={{ width: `${Math.min(100, meter * 100)}%` }} />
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

/** 4 KPI: okupansi yard, kontainer, triage halaman ini, peringatan aktif. */
export function KpiStrip({ blocks, rows, totalContainers, alertCount }: { blocks: YardBlock[]; rows: ContainerRow[]; totalContainers: number; alertCount: number }) {
  const current = blocks.reduce((s, b) => s + b.currentTeu, 0);
  const capacity = blocks.reduce((s, b) => s + b.capacityTeu, 0);
  const ratio = capacity ? current / capacity : 0;
  const triage = { FAST: 0, MEDIUM: 0, SLOW: 0 };
  for (const r of rows) if (r.predictedCluster) triage[r.predictedCluster] += 1;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Kpi icon={<Layers className="h-4 w-4" aria-hidden />} label="Okupansi yard" value={pct(ratio)} band={BAND(ratio)} meter={ratio}>
        <span className="tabular">{current} / {capacity} TEU</span>
      </Kpi>
      <Kpi icon={<Package className="h-4 w-4" aria-hidden />} label="Kontainer di yard" value={String(totalContainers)}>
        <span className="tabular">{rows.length} tampil di halaman ini</span>
      </Kpi>
      <Kpi icon={<CheckCircle2 className="h-4 w-4" aria-hidden />} label="Cepat · sedang · lambat" value={`${triage.FAST} · ${triage.MEDIUM} · ${triage.SLOW}`}>
        hasil triage pada halaman ini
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
